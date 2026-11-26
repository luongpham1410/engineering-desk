"""Exercise the real PDF worker, HTTP server, release archive and restore."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

from test_workflow import Client, signature_fixture
from operations import backup, restore
from pdf_tools import fitz
import workflow as wf


def sample(label, pages=2):
    with fitz.open() as doc:
        for i in range(pages):
            page=doc.new_page()
            page.insert_text((45,60),f'{label} / {i+1}')
            for index,role in enumerate(('DESIGN','CHECK','REVIEW','APPROVE')):
                page.insert_text((360,650+22*index),role,fontsize=12)
        return doc.tobytes()


class ControlledFlow(unittest.TestCase):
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
            env={**os.environ,'DESK_DATA':str(data),'DESK_SEAL_FILE':str(seal),'PYTHONIOENCODING':'utf-8'}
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
                    query=f'drawings/batch?project={pid}&checker=2'
                    def prepare(files):
                        return call(designer,'sets/prepare',dict(project_id=pid,checker_id=2,root='QA-SET',files=[dict(name=name+'.pdf',size=len(blob)) for name,blob in files]))['token']
                    def upload(name,blob,token):return call(designer,query+'&batch='+token,upload=(name+'.pdf','',blob),root='QA-SET')
                    files=[('A',sample('A1')),('B',sample('B1'))]; token=prepare(files)
                    a=upload(*files[0],token)
                    sp=f"sets/{a['set_id']}"; dp=f"drawings/{a['drawing_id']}"
                    call(designer,sp+'/submit',{},409)
                    upload(*files[1],token)
                    call(designer,sp+'/submit',{})
                    def revision():return call(designer,sp)['set']['revision']
                    def decision(actor,stage,choice='approve',rev=None,expected=200):
                        payload=dict(stage=stage,decision=choice,note='QA',revision=revision() if rev is None else rev)
                        if choice=='approve' and expected==200:
                            payload.update(signature_fixture(actor,sp,stage))
                        return call(actor,sp+'/decision',payload,expected)
                    def revise(label):
                        item=('A',sample(label)); batch=prepare([item]); upload(*item,batch); call(designer,sp+'/submit',{'token':batch})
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
                    job=call(office,sp+'/stamp',dict(reference='TEST',pages='all',size=.15,x=.2,y=.2,revision=revision()))['job']['id']
                    for _ in range(160):
                        outcome=call(office,'stamp-jobs/'+job)
                        if outcome['state'] not in ('running','bundling'):break
                        time.sleep(.15)
                    self.assertEqual(outcome['state'],'done',outcome)
                    blob=call(office,sp+'/bundle.pdf')
                    with fitz.open(stream=blob,filetype='pdf') as merged:
                        self.assertEqual(len(merged),5)
                        for page in list(merged)[1:]:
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
                    sheet=call(designer,'drawings',dict(project_id=pid,code='ONE',title='Standalone',checker_id=2))['id']
                    one=f'drawings/{sheet}'
                    call(designer,one+'/submit',upload=('one.pdf','',sample('Individual')))
                    for _ in range(100):
                        if call(designer,one)['preview']:break
                        time.sleep(.1)
                    for actor,stage in [(checker,'checking'),(reviewer,'reviewing'),(owner,'approving')]:
                        fields=signature_fixture(actor,one,stage)
                        fields['signature_sheets'][str(sheet)]['pages'][1]=[.1,.18,.28,.22] if stage=='checking' else fields['signature_sheets'][str(sheet)]['pages'][1]
                        call(actor,one+'/decision',dict(version=1,stage=stage,decision='approve',**fields))
                    call(office,one+'/stamp',dict(version=1,reference='SINGLE-TEST',page=1,x=.2,y=.2,size=.15))
                    final=call(office,one+'/stamped.pdf')
                    with fitz.open(stream=final,filetype='pdf') as signed:
                        for n,box in enumerate(((.45,.55,.59,.59),(.1,.18,.28,.22))):
                            page=signed[n];w,h=page.rect.width,page.rect.height
                            rect=fitz.Rect(box[0]*w,box[1]*h,box[2]*w,box[3]*h)
                            self.assertLess(min(page.get_pixmap(clip=rect).samples),70)
                    self.assertEqual(call(office,one+'/issue',dict(version=1,recipient='QA',copies=1))['digest'],hashlib.sha256(final).hexdigest())
                    self.assertTrue(call(office,one+'/versions/1/pages/2?controlled=1').startswith(b'\x89PNG'))
                finally:
                    process.terminate(); process.wait(10)
