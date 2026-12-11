"""Exercise the real PDF worker, HTTP server, release archive and restore."""
import hashlib
from io import BytesIO
import os
from pathlib import Path
from copy import deepcopy
import subprocess
import sys
import tempfile
import time
import unittest
from PIL import Image

from test_workflow import Client, prepared_designer, signature_fixture
from operations import backup, restore
from pdf_tools import fitz
from department_stamp.app.security import install_authorized_seal, is_admin
from department_stamp.app.settings import resource_root, Settings
from department_stamp.app.stamping import apply_position, placements, prepare_stamps, stamp_page, verify_stamped_pages
import workflow as wf


def sample(label, pages=2,codes=None):
    with fitz.open() as doc:
        for i in range(pages):
            page=doc.new_page()
            page.insert_text((45,60),f'{label} / {i+1}')
            if codes:page.insert_text((45,100),'Drawing No: '+codes[i])
            for index,role in enumerate(('DESIGN','CHECK','REVIEW','APPROVE')):
                page.insert_text((360,650+22*index),role,fontsize=12)
        return doc.tobytes()


class ControlledFlow(unittest.TestCase):
    def test_verify_each_visible_impression(self):
        with tempfile.TemporaryDirectory() as scratch:
            source=Path(scratch)/'source.pdf'; target=Path(scratch)/'output.pdf'
            with fitz.open(stream=sample('QA', 10),filetype='pdf') as doc:
                for n,page in enumerate(doc):
                    page.set_cropbox(fitz.Rect(15,25,575,820));page.set_rotation((n%4)*90)
                doc.save(source)
            with fitz.open() as icon:
                page=icon.new_page(width=100,height=100);page.draw_circle((50,50),40,color=(1,0,0),width=5)
                seal=page.get_pixmap(alpha=True).tobytes('png')
            settings=Settings.load(resource_root()/'config/settings.json');center=apply_position(settings,'top_left')
            stamps=prepare_stamps(settings,seal,'TEST');date_only=deepcopy(settings);date_only.seal.enabled=False
            for defect in ('both','seal',None):
                with fitz.open(source) as doc:
                    for n,page in enumerate(doc):
                        if n>=2 and defect=='both':continue
                        stamp_page(page,date_only if n==2 and defect=='seal' else settings,stamps,center)
                    doc.save(target)
                if defect:
                    with self.assertRaisesRegex(ValueError,'第 3 页.*'+('日期章' if defect=='both' else '受控章')):
                        verify_stamped_pages(source,target,settings,center)
                else:
                    self.assertEqual(verify_stamped_pages(source,target,settings,center),10)

    def assert_dual_stamp(self, page, position='configured'):
        settings = Settings.load(resource_root() / 'config/settings.json')
        center = apply_position(settings, position)
        for rect in placements(page, settings, center).values():
            pixels = page.get_pixmap(clip=rect, alpha=False).samples
            self.assertGreater(sum(r > g + 35 and r > b + 35 for r,g,b in
                                   zip(pixels[::3],pixels[1::3],pixels[2::3])), 40)

    @unittest.skipUnless(is_admin(), 'isolated authorized seal fixture needs Windows administrator')
    def test_delivery_restore_and_stale_package(self):
        with tempfile.TemporaryDirectory() as scratch:
            root=Path(scratch)
            db=root/'live.db'; data=root/'data'; data.mkdir()
            seal=data/'controlled-seal.png'
            with fitz.open() as doc:
                page=doc.new_page(width=100,height=100)
                page.draw_circle((50,50),43,color=(1,0,0),width=5)
                page.insert_text((20,53),'TEST ONLY',color=(1,0,0))
                page.get_pixmap(alpha=True).save(seal)
            wf.initialize(db,False)
            with wf.database(db,True) as conn:
                for name,role in [('Owner','owner'),('Checker','member'),('Reviewer','admin'),('Designer','member'),('Office','member')]:
                    wf.create_member(conn,dict(username=name,name=name,role=role,team='QA'))
            env={**os.environ,'DESK_DATA':str(data),'PROGRAMDATA':str(root),'PYTHONIOENCODING':'utf-8'}
            with subprocess.Popen([sys.executable,'-B','-u','server.py','--port','0','--db',str(db)],cwd=Path(__file__).parent,
                      stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf8',env=env) as process:
                try:
                    url=next(line.strip().split('http://')[-1] for line in process.stdout if 'http://127.0.0.1:' in line)
                    def call(client,path,body=None,expected=200,**kwargs):
                        status,out=client.request('/api/'+path,body,**kwargs)
                        self.assertEqual(status,expected,(path,out));return out
                    accounts=[]
                    for name in ('Owner','Checker','Reviewer','Designer','Office'):
                        client=Client('http://'+url);call(client,'login',{'username':name});accounts.append(client)
                    owner,checker,reviewer,designer,office=accounts
                    pid=call(owner,'projects',dict(code='QA',name='QA',status='active',reviewer_id=3,approver_id=1,stamper_id=5))['id']
                    task=call(owner,'tasks',dict(project_id=pid,title='Draw',due_at='2099-12-01',assignee_ids=[4]))['id']
                    call(designer,f'tasks/{task}/receive',{})
                    with wf.database(db, True) as conn:
                        prepared_designer(conn, pid, 4)
                    query=f'drawings/batch?project={pid}&checker=2'
                    def prepare(files):
                        return call(designer,'sets/prepare',dict(project_id=pid,checker_id=2,root='QA-SET',files=[dict(name=name+'.pdf',size=len(blob)) for name,blob in files]))['token']
                    def upload(name,blob,token):return call(designer,query+'&batch='+token,upload=(name+'.pdf','',blob),root='QA-SET')
                    files=[('A',sample('A1')),('B',sample('B1')),('C',sample('C1',10))]; token=prepare(files)
                    a=upload(*files[0],token)
                    sp=f"sets/{a['set_id']}"; dp=f"drawings/{a['drawing_id']}"
                    def revision():return call(designer,sp)['set']['revision']
                    call(designer,sp+'/submit',{'revision':revision(),'reviewer_id':3,'checker_id':2},409)
                    upload(*files[1],token)
                    c=upload(*files[2],token)
                    cpath=f"drawings/{c['drawing_id']}/versions/1"
                    call(designer,sp+'/submit',{'revision':revision(),'reviewer_id':3,'checker_id':2})
                    def decision(actor,stage,choice='approve',rev=None,expected=200):
                        payload=dict(stage=stage,decision=choice,note='QA',revision=revision() if rev is None else rev)
                        if choice=='approve' and expected==200:
                            payload.update(signature_fixture(actor,sp,stage))
                        return call(actor,sp+'/decision',payload,expected)
                    def revise(label):
                        item=('A',sample(label)); batch=prepare([item]); upload(*item,batch); call(designer,sp+'/submit',{'revision':revision(),'reviewer_id':3,'checker_id':2})
                    old=revision(); revise('A2');decision(checker,'checking',rev=old,expected=409)
                    def ready():
                        for _ in range(100):
                            if call(designer,dp)['preview']:return
                            time.sleep(.12)
                        self.fail('PDF preview unavailable')
                    ready();call(checker,dp+'/annotations',dict(version=2,stage='checking',page=2,x=.25,y=.4,note='Resize D12'))
                    markup=dp+'/versions/2/markups/2'
                    mark=dict(tool='arrow',points=[[.12,.2],[.74,.3]],color='#e03943',width=4)
                    payload=dict(stage='checking',revision=0,marks=[mark]);call(designer,markup,payload,403)
                    call(checker,markup,{**payload,'marks':[{**mark,'points':[[1.1,0],[0,0]]}]},400)
                    self.assertEqual(call(checker,markup,payload)['revision'],1);call(checker,markup,payload,409)
                    self.assertFalse(call(designer,markup)['editable']);self.assertEqual(call(designer,markup)['layers'][0]['marks'],[mark])
                    self.assertFalse(call(checker,dp+'/versions/2/markups/1')['layers'])
                    decision(checker,'checking','return');self.assertEqual(call(designer,dp)['annotations'][0]['page'],2)
                    call(designer,cpath+'/pages/10?controlled=1',expected=409)
                    call(checker,markup,{**payload,'revision':1},409);self.assertEqual(call(designer,markup)['pins'][0]['note'],'Resize D12')
                    revise('A3');ready()
                    unsigned=dict(decision='approve',stage='checking',revision=revision())
                    call(checker,sp+'/decision',unsigned,409)
                    fields=signature_fixture(checker,sp,'checking')
                    incomplete={k:dict(v) for k,v in fields['signature_sheets'].items()}
                    incomplete[str(a['drawing_id'])]['pages']=[]
                    call(checker,sp+'/decision',{**unsigned,**fields,'signature_sheets':incomplete},409)
                    self.assertEqual(call(checker,dp)['drawing']['status'],'checking')
                    self.assertEqual(call(checker,sp)['set']['status'],'checking')
                    self.assertEqual([s['role'] for s in call(checker,dp)['signatures']],['design'])
                    call(checker,sp+'/decision',{**unsigned,**fields,'signature_key':'obsolete'},409)
                    self.assertEqual(call(designer,markup)['layers'][0]['marks'],[mark]);self.assertFalse(call(checker,dp+'/versions/3/markups/2')['layers'])
                    for actor,stage in [(checker,'checking'),(reviewer,'reviewing'),(owner,'approving')]:decision(actor,stage)
                    call(office,sp+'/return',dict(revision=revision(),note='Adjust title block'))
                    self.assertEqual(call(designer,sp)['set']['status'],'returned')
                    revise('A4');ready()
                    for actor,stage in [(checker,'checking'),(reviewer,'reviewing'),(owner,'approving')]:decision(actor,stage)
                    def stamp_package():
                        job=call(office,sp+'/stamp',dict(layout='department-position-v1',position='top_left',revision=revision()))['job']['id']
                        for _ in range(160):
                            outcome=call(office,'stamp-jobs/'+job)
                            if outcome['state'] not in ('running','bundling'):return outcome
                            time.sleep(.15)
                        self.fail('盖章作业未结束')
                    rejected=stamp_package()
                    self.assertEqual(rejected['state'],'failed')
                    self.assertIn('授权素材',rejected['failed'][0]['message'])
                    self.assertEqual(call(office,sp)['set']['status'],'awaiting_stamp')
                    call(office,sp+'/bundle.pdf',expected=409)
                    install_authorized_seal(seal, root/'DepartmentPDFStamp')
                    outcome=stamp_package()
                    self.assertEqual(outcome['state'],'done',outcome)
                    self.assertEqual(outcome['stamped'],3)
                    self.assertEqual(call(office,dp)['drawing']['stamp_reference'],outcome['reference'])
                    last_pdf=call(office,cpath+'/pdf');self.assertEqual(last_pdf,call(office,f"drawings/{c['drawing_id']}/stamped.pdf"))
                    self.assertTrue(call(office,cpath+'/markups/10')['controlled'])
                    self.assertTrue(all(s['stage']=='stamped' and s['controlled'] for s in call(office,cpath+'/sheets')['sheets']))
                    self.assertTrue(call(office,dp+'/versions/2/markups/2')['historical'])
                    self.assertFalse(call(office,dp+'/versions/2/markups/2')['controlled'])
                    for query in ('','?thumb=1'):
                        explicit=query+('&' if query else '?')+'controlled=1'
                        self.assertEqual(call(office,cpath+'/pages/10'+query),call(office,cpath+'/pages/10'+explicit))
                    with fitz.open(stream=last_pdf,filetype='pdf') as doc, Image.open(BytesIO(call(office,cpath+'/pages/10'))) as image:
                        settings=Settings.load(resource_root()/'config/settings.json');center=apply_position(settings,'top_left')
                        page=doc[9]; scale=image.width/page.rect.width
                        for rect in placements(page,settings,center).values():
                            pixels=image.crop(tuple(round(v*scale) for v in rect)).convert('RGB').tobytes()
                            self.assertGreater(sum(r>g+35 and r>b+35 for r,g,b in zip(pixels[::3],pixels[1::3],pixels[2::3])),40)
                    blob=call(office,sp+'/bundle.pdf')
                    with fitz.open(stream=blob,filetype='pdf') as merged:
                        self.assertEqual(len(merged),15)
                        for page in list(merged)[1:]:
                            self.assert_dual_stamp(page,'top_left')
                            text=page.get_text().replace(' ','')
                            self.assertIn('Designer',text)
                            for top in (.55,.65,.75):
                                rect=fitz.Rect(.45*page.rect.width,top*page.rect.height,.59*page.rect.width,(top+.04)*page.rect.height)
                                self.assertLess(min(page.get_pixmap(clip=rect).samples),70)
                    sha=hashlib.sha256(blob).hexdigest()
                    call(office,sp+'/issue',dict(revision=revision(),recipient='Shop',copies=2,digest=sha))
                    self.assertEqual(call(office,dp+'/stamped.pdf')[:5],b'%PDF-')
                    backup_path=backup(db,root/'backups',data)
                    restored=restore(backup_path,root/'restored')
                    with wf.database(restored/'engineering.sqlite3') as conn:
                        self.assertEqual(conn.execute('SELECT digest FROM issues').fetchone()[0],sha)
                        output=Path(conn.execute('SELECT path FROM drawing_bundles').fetchone()[0]);self.assertEqual(output.read_bytes(),blob)
                        self.assertIsNotNone(conn.execute('SELECT received_at FROM tasks').fetchone()[0]);self.assertFalse(conn.execute('PRAGMA foreign_key_check').fetchall())
                    with wf.database(db) as conn:
                        out=Path(wf.bundle_for_set(conn,a['set_id'])['path'])
                    out.write_bytes(blob+b'QA integrity test')
                    call(office,sp+'/bundle.pdf',expected=409)
                    call(office,sp+'/issue',dict(revision=revision(),recipient='Shop',copies=1,digest=sha),409)
                    def approve_sheet(code,pages=2,card=None):
                        if card:
                            sheet=call(designer,card+'/submit',dict(version=1,checker_id=2,reviewer_id=3))['drawing_id']
                        else:
                            sheet=call(designer,'drawings',dict(project_id=pid,code=code,title='Standalone',checker_id=2))['id']
                            call(designer,f'drawings/{sheet}/upload?version=0',upload=(code+'.pdf','',sample(code,pages)))
                            call(designer,f'drawings/{sheet}/submit',{'version':1,'checker_id':2,'reviewer_id':3})
                        path=f'drawings/{sheet}'
                        for _ in range(100):
                            if call(designer,path)['preview']:break
                            time.sleep(.1)
                        for actor,stage in [(checker,'checking'),(reviewer,'reviewing'),(owner,'approving')]:
                            fields=signature_fixture(actor,path,stage)
                            if stage=='checking':
                                fields['signature_sheets'][str(sheet)]['pages'][1]=[.1,.18,.28,.22]
                            call(actor,path+'/decision',dict(version=1,stage=stage,decision='approve',**fields))
                        return path
                    base=f'projects/{pid}/file-cards'
                    codes=[f'QA-{i+1:02d}' for i in range(10)]
                    fid=call(designer,base+'/upload?owner=4&category=interface',upload=('ONE.pdf','',sample('ONE',10,codes)))['id']
                    card=f'{base}/{fid}'
                    call(owner,'tasks',dict(project_id=pid,title='Peer design task',due_at='2099-12-01',assignee_ids=[2]))
                    one=approve_sheet('ONE',10,card)
                    call(checker,card+'/versions/1/controlled.pdf',expected=404)
                    custom={'x':.24,'y':.35}
                    request=dict(version=1,layout='department-position-v1',position=custom)
                    preview_path=one+'/versions/1/stamp-preview/'
                    call(designer,preview_path+'1',expected=403)
                    call(office,preview_path+'11',expected=409)
                    preview=call(office,preview_path+'2')
                    self.assertTrue(preview['image'].startswith('iVBOR'))
                    self.assertEqual(set(preview['layouts']),{'custom','configured','top_left','top_right','bottom_left','bottom_right'})
                    call(designer,one+'/stamp',request,403)
                    call(office,one+'/stamp',{**request,'version':2},409)
                    call(office,one+'/stamp',{**request,'position':{'x':True,'y':.35}},400)
                    call(office,one+'/stamp',{**request,'position':{'x':.001,'y':.001}},409)
                    self.assertEqual(call(office,one)['drawing']['status'],'awaiting_stamp')
                    single=call(office,one+'/stamp',request)
                    self.assertIn('24.00%',call(office,one)['events'][-1]['note'])
                    self.assertRegex(single['reference'],r'^YZ-\d{8}-[0-9A-F]{16}$')
                    self.assertNotEqual(single['reference'],outcome['reference'])
                    call(office,one+'/stamp',request,403)
                    final=call(office,one+'/stamped.pdf')
                    self.assertEqual(call(checker,card+'/versions/1/controlled.pdf'),final)
                    call(designer,base+f'/upload?owner=4&category=interface&file={fid}&version=1',upload=('private-R2.pdf','',sample('R2')))
                    self.assertEqual([v['version'] for v in call(checker,card)['versions']],[1]);call(checker,card+'/versions/2',expected=404)
                    self.assertEqual(call(checker,card+'/versions/1/controlled.pdf'),final)
                    with fitz.open(stream=final,filetype='pdf') as signed:
                        self.assertEqual(len(signed),10)
                        for n,page in enumerate(signed):
                            box=(.1,.18,.28,.22) if n==1 else (.45,.55,.59,.59)
                            w,h=page.rect.width,page.rect.height
                            self.assert_dual_stamp(page,custom)
                            rect=fitz.Rect(box[0]*w,box[1]*h,box[2]*w,box[3]*h)
                            self.assertLess(min(page.get_pixmap(clip=rect).samples),70)
                    self.assertEqual(call(office,one+'/issue',dict(version=1,recipient='QA',copies=1))['digest'],hashlib.sha256(final).hexdigest())
                    self.assertTrue(call(office,one+'/versions/1/pages/2?controlled=1').startswith(b'\x89PNG'))
                    archive=call(office,base+'?owner=4');self.assertTrue(archive['archive'])
                    self.assertEqual(next(f['edition'] for f in archive['files'] if f['id']==fid),'V1.0')
                    call(office,card+'/versions/2',expected=404)
                    call(designer,card+'/versions/2',method='DELETE')
                    changes=card+'/versions/1/changes/'
                    patch_file=('delta.pdf','',sample('Updated',2,[codes[3],'QA-11']))
                    call(checker,changes+'plan',upload=patch_file,expected=403)
                    plan=call(designer,changes+'plan',upload=patch_file);self.assertEqual(plan['targets'],[4,0])
                    call(designer,changes+'apply',upload=patch_file,page_targets=[4,4],expected=422)
                    ambiguous=call(designer,changes+'auto',upload=('scan.pdf','',sample('scan',1)))
                    self.assertEqual(ambiguous['targets'],[None])
                    revision=call(designer,changes+'auto',upload=patch_file)['version']
                    self.assertEqual(revision,3)
                    call(designer,changes+'apply',upload=patch_file,page_targets=[4,0],expected=409)
                    change=call(designer,card)['versions'][0];self.assertEqual(change['edition'],'V0.03');self.assertEqual([c['page'] for c in change['changes']],[4,11])
                    revised=call(designer,card+'/submit',{'version':revision,'checker_id':2,'reviewer_id':3}); revised_path=f"drawings/{revised['drawing_id']}"
                    for _ in range(150):
                        if call(checker,revised_path)['preview']:break
                        time.sleep(.1)
                    for actor,stage in [(checker,'checking'),(reviewer,'reviewing'),(owner,'approving')]:
                        sheet=call(actor,revised_path+'/versions/1/sheets')['sheets'][0];self.assertEqual(sheet['pages'],11)
                        self.assertEqual([n for n,p in enumerate(sheet['edition']['pages'],1) if p['changed']],[4,11])
                        call(actor,revised_path+'/decision',dict(version=1,stage=stage,decision='approve',**signature_fixture(actor,revised_path,stage)))
                    call(office,revised_path+'/stamp',request)
                    self.assertEqual(call(office,card+'/versions/1/controlled.pdf'),final)
                    with fitz.open(stream=call(office,card+'/versions/3/controlled.pdf'),filetype='pdf') as result:
                        self.assertEqual(len(result),11)
                        for i,page in enumerate(result,1):
                            self.assertIn('Updated' if i in (4,11) else 'ONE',page.get_text());self.assert_dual_stamp(page,custom)
                            self.assertEqual(page.get_label(),f'{i} - V1.{int(i==4)}')
                            self.assertIn(f'V1.{int(i==4)}',page.get_text())
                    self.assertEqual(call(office,card)['versions'][0]['edition'],'V1.1')
                    other=approve_sheet('TWO')
                    third=approve_sheet('THREE')
                    versions={p.split('/')[-1]:1 for p in (other,third)}
                    call(office,f'projects/{pid}/stamp',dict(layout='department-v1.4',versions={other.split('/')[-1]:1}),409)
                    project_job=call(office,f'projects/{pid}/stamp',dict(layout='department-v1.4',versions=versions))['job']
                    for _ in range(160):
                        project_job=call(office,'stamp-jobs/'+project_job['id'])
                        if project_job['state'] not in ('running','bundling'):break
                        time.sleep(.15)
                    self.assertEqual((project_job['state'],project_job['stamped']),('done',2),project_job)
                    self.assertEqual(call(office,third)['drawing']['stamp_reference'],project_job['reference'])
                    self.assertEqual(call(office,other)['drawing']['stamp_reference'],project_job['reference'])
                    self.assertEqual(call(office,one)['drawing']['stamp_reference'],single['reference'])
                    with fitz.open(stream=call(office,other+'/stamped.pdf'),filetype='pdf') as controlled:
                        for page in controlled:self.assert_dual_stamp(page)
                finally:
                    process.terminate(); process.wait(10)
