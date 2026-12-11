"""End-to-end HTTP regression tests with isolated SQLite files."""
from concurrent.futures import ThreadPoolExecutor
import base64
import io
from http.cookiejar import CookieJar
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from datetime import datetime, timedelta
from urllib.parse import quote
from urllib.request import Request, build_opener, HTTPCookieProcessor
from urllib.error import HTTPError

from server import LocalServer
import workflow as wf
import project_files as cards


def saved_card(db, project, owner, category, name, data):
    ident=db.execute('''INSERT INTO project_files(id,project_id,owner_id,category,name,version)
        VALUES (1+MAX(COALESCE((SELECT MAX(id) FROM project_files),0),COALESCE((SELECT MAX(file_id) FROM project_file_retired_ids),0)),?,?,?,?,1)''',
        (project,owner,category,name)).lastrowid
    db.execute('INSERT INTO project_file_versions VALUES (?,?,?,?,?,?,?)',(ident,1,name,len(data),data,owner,wf.now()))
    return ident


def prepared_designer(db,project,owner):
    """Existing milestones for tests focused on downstream production."""
    if not db.execute("SELECT 1 FROM project_files WHERE project_id=? AND category='brief'",(project,)).fetchone():
        saved_card(db,project,owner,'brief','fixture-brief.txt',b'brief')
    reviewer = db.execute(
        "SELECT id FROM members WHERE active=1 AND id<>? "
        "ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'owner' THEN 1 ELSE 2 END, id LIMIT 1",
        (owner,),
    ).fetchone()
    if not reviewer:
        raise AssertionError(f'No reviewer fixture available for project {project}')
    reviewer_id = reviewer['id']
    for category in ('dfmea','cost','longlead','interface'):
        existing = db.execute(
            "SELECT id FROM project_files WHERE project_id=? AND owner_id=? AND category=? "
            "ORDER BY id LIMIT 1", (project, owner, category)
        ).fetchone()
        fid = existing['id'] if existing else saved_card(
            db, project, owner, category, 'fixture-'+category+'.txt', b'fixture'
        )
        if category in ('longlead','interface'):
            db.execute(
                "INSERT OR IGNORE INTO project_file_reviews(file_id,version,reviewer_id,status,submitted_at) "
                "VALUES (?,1,?,'completed',?)", (fid, reviewer_id, wf.now())
            )


class Client:
    def __init__(self, url):
        self.url = url
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))

    def request(self, path, data=None, method=None, *, upload=None, origin=None, folder='', root='',page_targets=None):
        headers = {'Origin': self.url if origin is None else origin}
        body = None
        if upload:
            if page_targets is not None:headers['X-Page-Targets']=json.dumps(page_targets)
            name, notice, content = upload
            headers['Content-Type'] = 'application/octet-stream'
            headers['X-Filename'] = quote(name, safe='')
            headers['X-Note'] = quote(notice, safe='')
            if folder:
                headers['X-Folder'] = quote(folder, safe='')
            if root:
                headers['X-Root'] = quote(root, safe='')
            body = content
        elif data is not None:
            headers['Content-Type'] = 'application/json'
            body = json.dumps(data).encode('utf-8')
        try:
            response = self.opener.open(Request(self.url + path, body, headers, method=method), timeout=60)
        except HTTPError as error:
            response = error
        with response:
            result = response.read()
            if result and response.headers.get_content_type() == 'application/json':
                result = json.loads(result)
            return response.status, result


def signature_fixture(client, path, stage):
    from PIL import Image, ImageDraw
    def fetch(url, body=None):
        status, result = client.request('/api/'+url,body)
        assert status==200,(url,result)
        return result
    profile = fetch('me/signature')
    if not profile['key']:
        image=Image.new('RGBA',(80,30)); ImageDraw.Draw(image).line([(3,23),(19,4),(29,21),(70,12)],fill='black',width=3)
        buf=io.BytesIO(); image.save(buf,'PNG')
        profile=fetch('me/signature',{'png':base64.b64encode(buf.getvalue()).decode()})
    detail=fetch(path)
    sheets=detail['drawings'] if 'set' in detail else [{**detail['drawing'],'pdf_pages':detail['preview_state']['pages']}]
    top={'checking':.55,'reviewing':.65,'approving':.75}[stage]
    return {'signature_key':profile['key'],'signature_sheets':{str(d['id']):{'version':d['version'],
        'pages':[[.45,top,.59,top+.04] for _ in range(d['pdf_pages'] or 0)]} for d in sheets}}


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.path = self.root / 'demo.sqlite3'
        wf.initialize(self.path, True)
        self.url = self.serve(self.path, True)
        self.owner = Client(self.url)

    def serve(self, path, demo):
        server = LocalServer(('127.0.0.1', 0), path, demo)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f'http://127.0.0.1:{server.server_port}'

    def call(self, client, path, data=None, method=None, expected=200, **extra):
        if path.endswith('/decision') and (data or {}).get('decision')=='approve' and 'stage' in data and expected==200:
            data={**signature_fixture(client,path.rsplit('/',1)[0],data['stage']),**data}
        if path.startswith('sets/') and path.endswith('/decision') and 'revision' not in data:
            current=self.call(client,path.rsplit('/',1)[0])['set']
            data={**data,'revision':current['revision']}
        status, result = client.request('/api/' + path, data, method, **extra)
        self.assertEqual(status, expected, (path, result))
        return result

    def as_user(self, user_id):
        client = Client(self.url)
        self.call(client, 'demo-login', {'userId': user_id})
        client.user_id = user_id
        return client

    def upload_for_review(self, client, path, upload):
        current = self.call(client, path)['drawing']['version']
        draft = self.call(client, path + f'/upload?version={current}', upload=upload)
        return self.call(client, path + '/submit', {'version':draft['version'],'checker_id':2,'reviewer_id':6})

    def publish_preview(self, *ids):
        from test_controlled import sample
        pdf = sample('Fixture',1)
        with wf.database(self.path,True) as db:
            for drawing_id in ids:
                version = wf.one(db,'drawings',drawing_id)['version']
                wf.set_version_pdf(db,drawing_id,version,'ready',pdf,1)

    def test_private_temporary_tasks_and_project_assignment_summary(self):
        mech, electrical = self.as_user(5), self.as_user(4)
        before = self.call(mech,'state')
        p = next(p for p in before['projects'] if p['id']==1)
        self.assertIn({'title':'绘制控制柜接线图','assignee_id':4},p['assignments'])
        self.assertNotIn('绘制控制柜接线图',[t['title'] for t in before['tasks']])
        self.assertNotIn(2,[p['id'] for p in before['projects']])
        self.assertIn({'title':'完善工位机架钣金图','assignee_id':5},next(p for p in self.call(electrical,'state')['projects'] if p['id']==1)['assignments'])
        for extra in ({'assignee_id':4},{'project_id':1},{'due_at':'2027-02-30'},{'progress':101},{'progress':-1},{'progress':True}):
            self.call(mech,'personal-tasks',{'title':'核对现场尺寸',**extra},expected=400)
        item=self.call(mech,'personal-tasks',{'title':'核对现场尺寸','progress':35})['id']
        after=self.call(mech,'state?since='+before['revision'])
        self.assertEqual(after['projects'],before['projects']); self.assertEqual(after['tasks'],before['tasks'])
        self.assertEqual(after['personal_tasks'][0]['status'],'progress')
        self.assertEqual(after['personal_tasks'][0]['progress'],35)
        for other in (electrical,self.owner):
            self.assertEqual([],self.call(other,'state')['personal_tasks'])
            self.call(other,f'personal-tasks/{item}',{'status':'done'},'PATCH',404)
        self.call(mech,f'personal-tasks/{item}',{'status':'done','title':'现场尺寸已核实'},'PATCH')
        self.assertEqual('done',self.call(self.as_user(5),'state')['personal_tasks'][0]['status'])
        self.assertEqual(self.call(mech,'state')['personal_tasks'][0]['progress'],100)
        self.call(mech,f'personal-tasks/{item}',{'status':'progress'},'PATCH')
        self.assertEqual('progress',self.call(mech,'state')['personal_tasks'][0]['status'])
        self.assertEqual(self.call(mech,'state')['personal_tasks'][0]['progress'],0)
        self.call(mech,f'personal-tasks/{item}',{'progress':100},'PATCH')
        self.assertEqual('done',self.call(mech,'state')['personal_tasks'][0]['status'])

    def test_overview_alarms_are_persisted_per_member_and_progress_is_per_assignee(self):
        before=self.call(self.owner,'state')
        project=next(item for item in before['projects'] if item['id']==1)
        self.assertTrue({'2','4','5'} <= set(project['assignee_progress']))
        self.assertTrue(all(0 <= value <= 100 for value in project['assignee_progress'].values()))
        alarm={'id':'qa-alarm-1','at':(datetime.now()+timedelta(minutes=25)).strftime('%Y-%m-%dT%H:%M'),'label':'图纸提交复核'}
        saved=self.call(self.owner,'overview/preferences',{'alarms':[alarm]},'PATCH')
        self.assertEqual(saved['alarms'],[alarm])
        self.assertEqual(self.call(self.owner,'state')['overview_prefs']['alarms'],[alarm])
        self.assertEqual(self.call(self.as_user(5),'state')['overview_prefs'].get('alarms',[]),[])
        for invalid in ([{**alarm,'id':'bad id'}],[{**alarm,'at':'2026-13-99T28:75'}],
                        [{**alarm,'at':(datetime.now()-timedelta(minutes=2)).strftime('%Y-%m-%dT%H:%M')}],
                        [{**alarm,'label':' '}],['not-an-alarm']):
            self.call(self.owner,'overview/preferences',{'alarms':invalid},'PATCH',400)

    def test_assignee_progress_parts_follow_submitted_file_categories(self):
        with wf.database(self.path,True) as db:
            groups=[db.execute('INSERT INTO project_file_groups(project_id,owner_id,name) VALUES (1,5,?)',(name,)).lastrowid
                    for name in ('布置图','原理图')]
            def file(category,name,group_id=None,submitted=False):
                file_id=db.execute('''INSERT INTO project_files(project_id,owner_id,category,group_id,name,version)
                    VALUES (1,5,?,?,?,1)''',(category,group_id,name)).lastrowid
                db.execute('''INSERT INTO project_file_versions(file_id,version,filename,size,contents,uploaded_by,uploaded_at)
                    VALUES (?,1,?,1,zeroblob(1),5,?)''',(file_id,name,wf.now()))
                if submitted:
                    db.execute('''INSERT INTO project_file_reviews(file_id,version,checker_id,reviewer_id,status,submitted_at)
                        VALUES (?,1,2,6,'reviewing',?)''',(file_id,wf.now()))
                return file_id
            file('purchase','预请购.xlsx',submitted=True)
            file('drawings','布置图.pdf',groups[0],True)
            file('bom','BOM.xlsx',submitted=True)
            file('output','输出资料.pdf',submitted=True)
            file('purchase','未发起的草稿.xlsx')
        project=next(item for item in self.call(self.owner,'state')['projects'] if item['id']==1)
        expected={**dict.fromkeys(cards.PREPARATION,0),'purchase':9,'drawings':18,'bom':9,'output':6}
        self.assertEqual(project['assignee_progress_parts']['5'],expected)
        self.assertEqual(project['assignee_progress']['5'],42)
        personal=next(item for item in self.call(self.as_user(5),'state')['projects'] if item['id']==1)
        self.assertEqual(personal['assignee_progress_parts'],{'5':expected})

    def test_dispatched_project_file_cards(self):
        mech, electrical, lead = self.as_user(5), self.as_user(4), self.as_user(3)
        base='projects/1/file-cards'
        defaults=self.call(mech,base+'?owner=5')['groups']
        self.assertEqual({g['name'] for g in defaults if g['category']=='interface'},
                         {'GA图','结构详图','辅控详图','接地线','基础载荷图','竣工文件'})
        self.assertEqual({g['name'] for g in defaults if g['category']=='drawings'},
                         {'底座','铺板','门板','装修','顶盖','附件'})
        def upload(actor,owner,category,name,content,extra='',expected=200):
            return self.call(actor,f'{base}/upload?owner={owner}&category={category}{extra}',
                             upload=(name,'',content),expected=expected)
        self.assertEqual(self.call(mech,base)['owner'],5)
        for title in ('电气新任务','同一人的第二项任务'):
            self.call(self.owner,'tasks',dict(project_id=1,assignee_ids=[7],title=title,due_at='2099-01-01'))
        self.assertEqual(self.call(self.as_user(7),base)['owner'],7)
        self.assertEqual(self.call(self.owner,base+'/owners')['owners'],[])
        self.assertEqual([p['id'] for p in self.call(mech,base)['owners']],[5])
        self.call(lead,base+'?owner=5',expected=404)
        self.call(lead,base+'?owner=4',expected=404)
        self.call(mech,'projects/2/file-cards',expected=404)
        self.call(electrical,base+'?owner=5',expected=404)
        for client,owner,code in [(mech,4,403),(lead,5,403),(self.owner,5,403)]:
            upload(client,owner,'input','file.txt',b'wrong',expected=code)
        with wf.database(self.path,True) as db:
            for uid in (5,4):prepared_designer(db,1,uid)
        group=self.call(mech,base+'/groups',{'owner':5,'name':'布置图'})['id']
        other=self.call(mech,base+'/groups',{'owner':5,'name':'原理图'})['id']
        self.call(mech,base+'/groups',{'owner':5,'name':'布置图'},expected=409)
        self.call(electrical,base+'/groups',{'owner':4,'name':'布置图'})
        scope=f'&group={group}'
        upload(electrical,4,'drawings','A.dwg',b'wrong',scope,404)
        upload(mech,5,'bom','A.xlsx',b'wrong',scope,404)
        for category,name in [('cost','合同.docx'),('purchase','清单.xls'),('bom','BOM.xlsx'),('output','输出.pdf'),('drawings','注释.txt')]:
            result=upload(mech,5,category,name,b'original');self.assertEqual(result['version'],1)
        for name in ('变更.doc','变更.TXT'):
            upload(mech,5,'cost',name,b'information')
        upload(mech,5,'cost','bad.exe',b'wrong',expected=415)
        item=upload(mech,5,'drawings','A.dwg',b'dwg v1',scope)['id']
        path=f'{base}/{item}'
        upload(electrical,4,'drawings','A.dwg',b'independent')
        upload(mech,5,'drawings','A.dwg',b'another group',f'&group={other}')
        upload(mech,5,'drawings','a.DWG',b'other',scope,409)
        revision=scope+f'&file={item}&version=1'
        self.assertEqual(upload(mech,5,'drawings','A-R2.dwg',b'dwg v2',revision)['version'],2)
        upload(mech,5,'drawings','A.dwg',b'stale',revision,409)
        upload(mech,5,'drawings','A.dwg',b'wrong',f'&group={other}&file={item}&version=2',404)
        self.assertEqual([v['version'] for v in self.call(mech,path)['versions']],[2,1])
        self.assertEqual(self.call(mech,path+'/versions/1'),b'dwg v1')

        self.assertEqual(self.call(mech,path+'/versions/2'),b'dwg v2')
        for client in (self.owner,lead):
            self.call(client,path,expected=404)
            self.call(client,path+'/versions/2',expected=404)
        self.call(electrical,path+'/versions/1',expected=404)
        self.call(mech,path+'/versions/3',expected=404)
        self.call(mech,path.replace('/1/file-cards','/4/file-cards')+'/versions/1',expected=404)
        self.assertEqual(len([f for f in self.call(mech,base+'?owner=5')['files'] if not f['filename'].startswith('fixture-')]),9)
        binary=bytes(range(256))*8193
        large=upload(mech,5,'output','多块传输.dwg',binary)
        self.assertEqual(self.call(mech,f"{base}/{large['id']}/versions/1"),binary)
        with wf.database(self.path,True) as db:
            db.execute("UPDATE projects SET status='closed' WHERE id=1")
        self.assertFalse(self.call(mech,base)['editable'])
        upload(mech,5,'drawings','A.dwg',b'closed',scope,409)
        self.assertEqual(self.call(mech,path+'/versions/1'),b'dwg v1')

    def test_preparation_total_schedule_and_drawing_type_schedule(self):
        owner,mech=self.owner,self.as_user(5)
        baseline=self.call(owner,'state')['projects']
        before=next(p for p in baseline if p['id']==1)['progress']
        route='projects/1/designers/5/schedule/preparation_total'
        saved=self.call(owner,route,{'field':'start_at','value':'2027-01-05','revision':0},method='PATCH')
        self.assertEqual(saved['start_at'],'2027-01-05')
        saved=self.call(owner,route,{'field':'due_at','value':'2027-01-20','revision':saved['revision']},method='PATCH')
        self.assertEqual(saved['due_at'],'2027-01-20')
        project=next(p for p in self.call(owner,'state')['projects'] if p['id']==1)
        expected={
            'brief':('2027-01-05','2027-01-08'),
            'dfmea':('2027-01-05','2027-01-12'),
            'cost':('2027-01-05','2027-01-14'),
            'longlead':('2027-01-05','2027-01-12'),
            'interface':('2027-01-05','2027-01-20'),
        }
        for step,(start,due) in expected.items():
            self.assertEqual((project['step_schedules']['5'][step]['start_at'],
                              project['step_schedules']['5'][step]['due_at']),(start,due))
        self.assertEqual(project['progress'],before)

        production_route='projects/1/designers/5/schedule/production_total'
        production=self.call(owner,production_route,
            {'field':'start_at','value':'2027-01-21','revision':0},method='PATCH')
        production=self.call(owner,production_route,
            {'field':'due_at','value':'2027-02-15','revision':production['revision']},method='PATCH')
        project=next(p for p in self.call(owner,'state')['projects'] if p['id']==1)
        schedules=project['step_schedules']['5']
        self.assertEqual((schedules['production_total']['start_at'],schedules['production_total']['due_at']),
                         ('2027-01-21','2027-02-15'))
        expected_production={
            'purchase':('2027-01-21','2027-01-28'),
            'drawings':('2027-01-21','2027-02-15'),
            'bom':('2027-01-21','2027-02-11'),
            'output':('2027-01-21','2027-02-15'),
        }
        for step,(start,due) in expected_production.items():
            self.assertEqual((schedules[step]['start_at'],schedules[step]['due_at']),(start,due))
        production=self.call(owner,production_route,
            {'field':'start_at','value':'2027-01-22','revision':production['revision']},method='PATCH')
        production=self.call(owner,production_route,
            {'field':'due_at','value':'2027-02-16','revision':production['revision']},method='PATCH')
        refreshed=next(p for p in self.call(owner,'state')['projects'] if p['id']==1)['step_schedules']['5']
        updated_production={
            'purchase':('2027-01-22','2027-01-29'),
            'drawings':('2027-01-22','2027-02-16'),
            'bom':('2027-01-22','2027-02-12'),
            'output':('2027-01-22','2027-02-16'),
        }
        for step,(start,due) in updated_production.items():
            self.assertEqual((refreshed[step]['start_at'],refreshed[step]['due_at']),(start,due))
        production=self.call(owner,production_route,
            {'field':'due_at','value':'2027-01-23','revision':production['revision']},method='PATCH')
        short_cycle=next(p for p in self.call(owner,'state')['projects'] if p['id']==1)
        self.assertEqual(short_cycle['step_schedules']['5']['bom']['due_at'],'2027-01-22')
        self.assertEqual(short_cycle['progress'],before)
        self.call(mech,route,{'field':'start_at','value':'2027-01-06','revision':saved['revision']},
                  method='PATCH',expected=403)
        self.call(owner,route,{'field':'start_at','value':'2027-01-21','revision':saved['revision']},
                  method='PATCH',expected=400)

        groups=self.call(mech,'projects/1/file-cards?owner=5')['groups']
        group=next(g for g in groups if g['name']=='GA图' and g['category']=='interface')
        schedule_route=f"projects/1/designers/5/schedule/drawing_group_{group['id']}"
        self.call(owner,schedule_route,{'field':'start_at','value':'2027-02-01','revision':0},method='PATCH')
        self.call(owner,schedule_route,{'field':'due_at','value':'2027-02-04','revision':1},method='PATCH')
        snapshot=next(p for p in self.call(owner,'state')['projects'] if p['id']==1)
        self.assertEqual((snapshot['step_schedules']['5'][f"drawing_group_{group['id']}"]['start_at'],
                          snapshot['step_schedules']['5'][f"drawing_group_{group['id']}"]['due_at']),
                         ('2027-02-01','2027-02-04'))

        extra=self.call(mech,'projects/1/file-cards/groups',{'owner':5,'category':'interface','name':'临时类型'})['id']
        extra_route=f'projects/1/designers/5/schedule/drawing_group_{extra}'
        self.call(owner,extra_route,{'field':'start_at','value':'2027-03-01','revision':0},method='PATCH')
        self.call(mech,f'projects/1/file-cards/groups/{extra}?owner=5',method='DELETE')
        final=next(p for p in self.call(owner,'state')['projects'] if p['id']==1)
        self.assertNotIn(f'drawing_group_{extra}',final['step_schedules'].get('5',{}))

    def test_preparation_gates_and_shared_brief(self):
        author,peer,reviewer,outsider=(self.as_user(n) for n in (5,4,6,8))
        base='projects/1/file-cards'
        def upload(actor,owner,category,name,query='',expected=200):
            return self.call(actor,f'{base}/upload?owner={owner}&category={category}{query}',
                             upload=(name,'',name.encode()),expected=expected)
        def status():
            return next(p for p in self.call(author,'state')['projects'] if p['id']==1)
        for category in cards.PRODUCTION:
            upload(author,5,category,'early.txt',expected=409)
        upload(author,5,'input','retired.txt',expected=400)
        shared=upload(author,5,'brief','shared.txt')['id']
        path=f'{base}/{shared}'
        self.call(author,path+'/submit',{'version':1,'reviewer_id':6},expected=409)
        self.assertEqual(self.call(peer,path+'/versions/1'),b'shared.txt')
        self.call(outsider,path+'/versions/1',expected=404)
        revision=f'&file={shared}&version=1'
        upload(outsider,5,'brief','no.txt',revision,403)
        upload(peer,5,'brief','revised.txt',revision)
        upload(author,5,'brief','stale.txt',revision,409)
        self.assertEqual(self.call(peer,path)['versions'][0]['uploader'],'张三')
        self.assertEqual(self.call(author,path+'/versions/2'),b'revised.txt')
        self.call(author,base+'/dfmea',{'skip':True})
        upload(author,5,'cost','cost.xlsx')
        self.assertEqual(status()['progress'],18)
        req=upload(author,5,'longlead','material.txt')['id']
        request=f'{base}/{req}'
        self.call(author,request+'/submit',{'version':1,'reviewer_id':6})
        self.call(reviewer,request+'/decision',{'version':1,'decision':'approve'})
        self.assertEqual(status()['progress'],18)
        self.call(self.owner,request+'/decision',{'version':1,'decision':'approve'})
        self.assertEqual(status()['progress'],24)
        for name in ('一次','二次'):
            group=self.call(author,base+'/groups',{'category':'interface','owner':5,'name':name})['id']
            with wf.database(self.path,True) as db:
                fid=saved_card(db,1,5,'interface',name+'.pdf',b'closed fixture')
                db.execute('UPDATE project_files SET group_id=? WHERE id=?',(group,fid))
                db.execute("INSERT INTO project_file_reviews(file_id,version,reviewer_id,status,submitted_at) VALUES (?,1,6,'completed',?)",(fid,wf.now()))
        self.assertEqual(status()['progress'],40)
        self.assertTrue(status()['production_ready']['5'])
        self.assertFalse(status()['production_ready']['4'])
        self.call(author,base+'/groups',{'category':'drawings','owner':5,'name':'一次'})
        upload(author,5,'drawings','cross.pdf',f'&group={group}',404)
        upload(author,5,'purchase','ok.txt')
        self.call(author,base+'/dfmea',{'skip':False})
        self.assertFalse(status()['production_ready']['5'])
        upload(author,5,'dfmea','risk.xlsx')
        self.assertTrue(status()['production_ready']['5'])

    def test_card_review_visibility_by_version(self):
        author,peer,reviewer,checker,stranger=(self.as_user(i) for i in (5,4,6,2,8))
        base='projects/1/file-cards'
        def upload(name,content,revision='',category='input'):
            if category=='input' and not revision:
                with wf.database(self.path,True) as db:return saved_card(db,1,5,category,name,content)
            return self.call(author,f'{base}/upload?owner=5&category={category}{revision}',upload=(name,'',content))['id']
        fid=upload('清单.xlsx',b'v1'); pending=base+f'/{fid}'; download=pending+'/versions/'
        extra=upload('私人清单.xlsx',b'private')
        def files(actor):return [f for a in self.call(actor,'state')['file_boards'].get('1',[]) if a['owner']==5 for f in a['files']]
        self.assertEqual(files(peer),[]);self.assertEqual(files(reviewer),[])
        self.call(peer,pending+'/submit',{'version':1},expected=404)
        self.call(author,pending+'/submit',{'version':1,'reviewer_id':6});self.call(author,pending+'/submit',{'version':1},expected=409)
        self.assertEqual([(f['id'],f['handler_id']) for f in files(reviewer)],[(fid,6)])
        self.call(reviewer,base+f'/{extra}',expected=404);self.call(peer,download+'1',expected=404)
        self.call(peer,pending+'/decision',{'version':1,'decision':'approve'},expected=404)
        self.call(reviewer,pending+'/decision',{'version':1,'decision':'return','note':'补充材料'})
        self.assertEqual(files(reviewer),[])
        self.assertEqual(next(f for f in files(author) if f['id']==fid)['note'],'补充材料')
        upload('清单修订.xlsx',b'v2',f'&file={fid}&version=1');self.call(author,pending+'/submit',{'version':2,'reviewer_id':6})
        upload('下版私人文件.xlsx',b'v3',f'&file={fid}&version=2');self.call(author,pending+'/submit',{'version':3},expected=409)
        self.assertEqual([f['version'] for f in files(reviewer)],[2]);self.call(reviewer,download+'3',expected=404)
        self.call(reviewer,pending+'/decision',{'version':2,'decision':'approve'});self.call(reviewer,pending+'/decision',{'version':2,'decision':'approve'},expected=409)
        self.assertEqual([(f['filename'],f['stage']) for f in files(peer)],[('清单修订.xlsx','completed')]); self.assertEqual(self.call(peer,download+'2'),b'v2')
        self.assertEqual([v['version'] for v in self.call(peer,pending)['versions']],[2]);self.call(peer,download+'3',expected=404);self.call(stranger,download+'2',expected=404)
        from test_controlled import sample
        drawing=upload('机架.pdf',sample('card',1),category='interface'); path=f'{base}/{drawing}'
        self.call(author,path+'/submit',{'version':1,'checker_id':5},expected=400)
        result=self.call(author,path+'/submit',{'version':1,'checker_id':2,'reviewer_id':6}); did=result['drawing_id']
        self.publish_preview(did)
        separate=upload('独立流程.pdf',sample('other',1),category='interface')
        other=self.call(author,f'{base}/{separate}/submit',{'version':1,'checker_id':2,'reviewer_id':6})['drawing_id']
        self.publish_preview(other)
        catalog=lambda version:self.call(checker,f'drawings/{did}/versions/{version}/sheets')
        self.assertEqual(catalog(1)['scope'],'file')
        self.assertEqual([(v['id'],v['version']) for v in catalog(1)['sheets']],[(did,1)])
        self.assertEqual(next(f for f in files(checker) if f['id']==drawing)['stage'],'checking')
        self.call(checker,path+'/decision',{'version':1,'decision':'approve'},expected=404)
        self.call(checker,f'drawings/{did}/decision',{'stage':'checking','version':1,'decision':'return','note':'改标题栏'})
        self.call(author,f'drawings/{did}/revise?version=1',upload=('新.pdf','',b'changed'),expected=409)
        upload('机架R2.pdf',sample('card2',1),f'&file={drawing}&version=1',category='interface')
        revised=self.call(author,path+'/submit',{'version':2,'checker_id':2,'reviewer_id':6});self.assertEqual((revised['drawing_id'],revised['drawing_version']),(did,2))
        self.call(peer,path+'/versions/2/controlled.pdf',expected=404)
        self.publish_preview(did)
        self.assertEqual([(v['id'],v['version']) for v in catalog(1)['sheets']],[(did,1)])
        self.assertEqual([(v['id'],v['version']) for v in catalog(2)['sheets']],[(did,2)])
        for actor,stage in [(checker,'checking'),(reviewer,'reviewing'),(self.owner,'approving')]:
            self.assertEqual(next(f for f in files(actor) if f['id']==drawing)['stage'],stage)
            self.call(actor,f'drawings/{did}/decision',{'stage':stage,'version':2,'decision':'approve'})
        self.assertEqual(next(f for f in files(self.as_user(9)) if f['id']==drawing)['stage'],'awaiting_stamp')
        self.call(peer,path+'/versions/2',expected=404)

    def test_selected_route_skips_checker_through_seal(self):
        from test_controlled import sample
        author, reviewer, old_reviewer = (self.as_user(i) for i in (5,8,6))
        base='projects/1/file-cards'
        blob=sample('ROUTE',2)
        fid=self.call(author,base+'/upload?owner=5&category=interface',upload=('route.pdf','',blob))['id']
        submit=f'{base}/{fid}/submit'
        for invalid in ({},{'reviewer_id':8,'standardize':True},{'reviewer_id':8,'checker_id':8},{'reviewer_id':5}):
            self.call(author,submit,{'version':1,**invalid},expected=400)
        did=self.call(author,submit,{'version':1,'reviewer_id':8,'standardize':False})['drawing_id']
        path=f'drawings/{did}'
        detail=self.call(reviewer,path)['drawing']
        self.assertEqual((detail['status'],detail['checker_id'],detail['current_assignee_id']),('reviewing',None,8))
        self.call(old_reviewer,path,expected=404)
        with wf.database(self.path,True) as db:
            wf.set_version_pdf(db,did,1,'ready',blob,2)
        self.call(reviewer,path+'/decision',dict(stage='reviewing',version=1,decision='approve',note='signed'))
        area=self.call(reviewer,base+'?owner=5')
        self.assertTrue(area['review_frame'])
        self.assertTrue(next(f for f in area['files'] if f['id']==fid)['reviewed_by_me'])
        self.assertEqual(len(self.call(reviewer,submit.removesuffix('/submit')+'/versions/1/preview')['pages']),2)
        self.call(self.owner,path+'/decision',dict(stage='approving',version=1,decision='approve',note='signed'))
        with wf.database(self.path) as db:
            wf.require_complete_signatures(db,did,1)
            self.assertEqual({s['role'] for s in wf.signatures(db,did,1)},{'design','review','approve'})
        self.assertTrue(self.call(self.as_user(9),path)['drawing']['can_stamp'])

    def test_external_reviewer_retains_only_reviewed_versions_and_designers_releases(self):
        author,other,reviewer,external=(self.as_user(i) for i in (5,4,6,8))
        base='projects/1/file-cards'
        def upload(actor,owner,name,suffix=''):
            if not suffix:
                with wf.database(self.path,True) as db:return f"{base}/{saved_card(db,1,owner,'input',name,name.encode())}"
            result=self.call(actor,f'{base}/upload?owner={owner}&category=input{suffix}',upload=(name,'',name.encode()))
            return f"{base}/{result['id']}"
        def release(actor,owner,name):
            path=upload(actor,owner,name)
            self.call(actor,path+'/submit',{'version':1,'reviewer_id':6})
            self.call(reviewer,path+'/decision',{'version':1,'decision':'approve'})
            return path
        shared=release(author,5,'closed.txt')
        unrelated=release(other,4,'other-designer.txt')
        own=upload(author,5,'signed.txt')
        self.call(author,own+'/submit',{'version':1,'checker_id':6,'reviewer_id':8})
        waiting=self.call(external,base+'?owner=5')
        self.assertTrue(waiting['review_frame'])
        self.assertEqual([(r['filename'],r['handler_id']) for r in waiting['files']],[('signed.txt',6)])
        self.call(external,own+'/decision',{'version':1,'decision':'approve'},expected=409)
        self.call(reviewer,own+'/decision',{'version':1,'decision':'approve'})
        self.call(external,shared,expected=404)
        self.call(external,own+'/decision',{'version':1,'decision':'approve'})
        upload(author,5,'draft.txt','&file='+own.split('/')[-1]+'&version=1')
        pending=upload(author,5,'other-review.txt')
        self.call(author,pending+'/submit',{'version':1,'reviewer_id':6})
        external=self.as_user(8)
        state=self.call(external,'state')
        area=state['file_boards']['1']
        self.assertTrue(next(p for p in state['projects'] if p['id']==1)['review_only'])
        self.assertEqual([a['owner'] for a in area],[5])
        self.assertTrue(area[0]['review_frame'])
        self.assertFalse(area[0]['editable'])
        self.assertEqual({(r['filename'],r['reviewed_by_me'],r['handler_id']) for r in area[0]['files']},
                         {('signed.txt',1,None),('closed.txt',0,None)})
        self.assertEqual(self.call(external,shared+'/versions/1'),b'closed.txt')
        self.assertEqual(len(self.call(external,shared+'/versions/1/preview')['pages']),1)
        self.assertEqual([r['version'] for r in self.call(external,own)['versions']],[1])
        for path in (own+'/versions/2',own+'/versions/2/preview',pending,unrelated,base+'?owner=4'):
            self.call(external,path,expected=404)
        self.call(reviewer,pending+'/decision',{'version':1,'decision':'approve'})
        self.assertEqual(self.call(external,pending+'/versions/1'),b'other-review.txt')

    def test_purchase_bom_output_require_approval_and_release_to_project_and_office(self):
        with wf.database(self.path,True) as db:prepared_designer(db,1,5)
        author,peer,reviewer=(self.as_user(i) for i in (5,4,6))
        with wf.database(self.path) as db:
            approver_id=wf.one(db,'projects',1)['approver_id']
        base='projects/1/file-cards'
        with wf.database(self.path,True) as db:
            db.execute('UPDATE projects SET stamper_id=? WHERE id=1',(8,))
        approver=self.as_user(approver_id)
        office=self.as_user(8)
        filenames=[]
        for category,name in [('purchase','预请购.xlsx'),('bom','BOM.xlsx'),('output','输出.docx')]:
            uploaded=self.call(author,f'{base}/upload?owner=5&category={category}',upload=(name,'',b'file content'))
            path=f'{base}/{uploaded["id"]}'
            self.call(author,path+'/submit',{'version':1,'reviewer_id':6,'standardize':False})
            filenames.append(name)
            self.assertEqual(next(f for area in self.call(reviewer,'state')['file_boards']['1']
                                  for f in area['files'] if f['filename']==name)['stage'],'reviewing')
            self.call(reviewer,path+'/decision',{'version':1,'decision':'approve'})
            self.assertEqual(next(f for area in self.call(approver,'state')['file_boards']['1']
                                  for f in area['files'] if f['filename']==name)['stage'],'approving')
            self.assertNotIn(name,[f['filename'] for area in self.call(peer,'state')['file_boards'].get('1',[])
                                   for f in area['files']])
            self.assertNotIn(name,[f['filename'] for area in self.call(office,'state')['file_boards'].get('1',[])
                                   for f in area['files']])
            self.call(approver,path+'/decision',{'version':1,'decision':'approve'})
            self.assertEqual(next(f for area in self.call(peer,'state')['file_boards']['1']
                                  for f in area['files'] if f['filename']==name)['stage'],'completed')
            self.assertEqual(next(f for area in self.call(office,'state')['file_boards']['1']
                                  for f in area['files'] if f['filename']==name)['stage'],'completed')
            office_area=next(area for area in self.call(office,'state')['file_boards']['1'] if area['owner']==5)
            self.assertTrue(office_area['archive'])
            self.call(approver,path+'/decision',{'version':1,'decision':'approve'},expected=409)
        self.assertEqual(filenames,['预请购.xlsx','BOM.xlsx','输出.docx'])
        self.assertNotEqual(approver_id,8)

    def test_personal_task_not_started_and_interface_preferences(self):
        mech=self.as_user(5)
        item=self.call(mech,'personal-tasks',{'title':'准备交底材料'})['id']
        row=lambda:next(t for t in self.call(mech,'state')['personal_tasks'] if t['id']==item)
        self.assertEqual((row()['status'],row()['progress']),('pending',0))
        self.call(mech,f'personal-tasks/{item}',{'status':'pending','progress':40},'PATCH')
        self.assertEqual((row()['status'],row()['progress']),('progress',40))
        self.call(mech,f'personal-tasks/{item}',{'status':'pending'},'PATCH')
        self.assertEqual((row()['status'],row()['progress']),('pending',0))
        self.call(mech,f'personal-tasks/{item}',{'status':'done'},'PATCH')
        self.call(mech,f'personal-tasks/{item}',{'status':'pending'},'PATCH')
        self.assertEqual((row()['status'],row()['progress']),('pending',0))
        self.call(mech,'personal-tasks',{'title':'直接完成','status':'done'},expected=400)
        # A database made before version 60 gains the third status and keeps its rows.
        with wf.database(self.path,True) as db:
            db.execute('ALTER TABLE personal_tasks RENAME TO personal_old')
            db.execute("""CREATE TABLE personal_tasks (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES members(id),
                title TEXT NOT NULL, description TEXT NOT NULL, due_at TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('progress','done')), updated_at TEXT NOT NULL,
                progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100))""")
            db.execute("INSERT INTO personal_tasks SELECT id,owner_id,title,description,due_at,'progress',updated_at,25 FROM personal_old")
            db.execute('DROP TABLE personal_old')
            wf.migrate(db)
            self.assertEqual(db.execute('SELECT status,progress FROM personal_tasks WHERE id=?',(item,)).fetchone()[:],('progress',25))
            db.execute("UPDATE personal_tasks SET status='pending',progress=0 WHERE id=?",(item,))
        # Interface preferences are kept with the account and leave the other settings alone.
        ui={'skin':'paper','accent':{'main':'#1868DB'},'pj6View':'cards'}
        self.assertEqual(self.call(mech,'overview/preferences',{'ui':ui},'PATCH')['ui'],ui)
        self.assertEqual(self.call(mech,'state')['overview_prefs']['ui'],ui)
        self.call(mech,'overview/preferences',{'ui':{'bad key':1}},'PATCH',400)
        self.call(mech,'overview/preferences',{'ui':{'big':'x'*9000}},'PATCH',400)
        self.call(mech,'overview/preferences',{'ui':ui,'shortcuts':[]},'PATCH',400)

    def test_each_review_stage_keeps_its_own_note(self):
        with wf.database(self.path,True) as db:prepared_designer(db,1,5)
        author,checker,reviewer=(self.as_user(i) for i in (5,2,6))
        with wf.database(self.path) as db:
            approver_id=wf.one(db,'projects',1)['approver_id']
        approver=self.as_user(approver_id)
        base='projects/1/file-cards'

        def card(client,name):
            return next(f for area in self.call(client,'state')['file_boards']['1'] for f in area['files'] if f['filename']==name)

        def submitted(name):
            uploaded=self.call(author,f'{base}/upload?owner=5&category=bom',upload=(name,'',b'file content'))
            path=f'{base}/{uploaded["id"]}'
            self.call(author,path+'/submit',{'version':1,'checker_id':2,'reviewer_id':6})
            return path

        path=submitted('BOM-A.xlsx')
        self.assertEqual(card(author,'BOM-A.xlsx')['stage_notes'],[])
        self.call(checker,path+'/decision',{'version':1,'decision':'approve','note':'标准化：料号格式已核对'})
        self.call(reviewer,path+'/decision',{'version':1,'decision':'approve','note':'审核：数量与图纸一致'})
        self.call(approver,path+'/decision',{'version':1,'decision':'approve'})
        for source in (card(author,'BOM-A.xlsx'),self.call(author,path)['versions'][0]):
            self.assertEqual(source['note'],'')
            self.assertEqual([(n['stage'],n['member_id'],n['decision'],n['note']) for n in source['stage_notes']],
                             [('checking',2,'approve','标准化：料号格式已核对'),('reviewing',6,'approve','审核：数量与图纸一致'),
                              ('approving',approver_id,'approve','')])
            self.assertTrue(all(n['at'] for n in source['stage_notes']))
            self.assertFalse({'checker_note','reviewer_note','approver_note','checked_at','reviewed_at','approved_at','decided_at'}&set(source))

        path=submitted('BOM-B.xlsx')
        self.call(checker,path+'/decision',{'version':1,'decision':'approve','note':'标准化通过'})
        self.call(reviewer,path+'/decision',{'version':1,'decision':'return','note':'缺少备件清单'})
        returned=card(author,'BOM-B.xlsx')
        self.assertEqual((returned['stage'],returned['note']),('returned','缺少备件清单'))
        self.assertEqual([(n['stage'],n['decision'],n['note']) for n in returned['stage_notes']],
                         [('checking','approve','标准化通过'),('reviewing','return','缺少备件清单')])
        self.assertTrue(all(n['at'] for n in returned['stage_notes']))

        # A record written before the stage columns existed has one note; a restart files it under the stage that wrote it.
        with wf.database(self.path,True) as db:
            legacy=saved_card(db,1,5,'output','旧记录.docx',b'legacy')
            db.execute("""INSERT INTO project_file_reviews(file_id,version,checker_id,checked_at,reviewer_id,approver_id,status,submitted_at,decided_at,note)
                          VALUES (?,1,2,?,6,?,'returned',?,?,'旧版退回意见')""",(legacy,wf.now(),approver_id,wf.now(),wf.now()))
        for _ in range(2):
            wf.initialize(self.path,True)
            old=card(author,'旧记录.docx')
            self.assertEqual(old['note'],'旧版退回意见')
            self.assertEqual([(n['stage'],n['member_id'],n['decision'],n['note']) for n in old['stage_notes']],[('reviewing',6,'return','旧版退回意见')])
        self.assertEqual([(n['stage'],n['note']) for n in card(author,'BOM-B.xlsx')['stage_notes']],
                         [('checking','标准化通过'),('reviewing','缺少备件清单')])

    def test_batch_card_submit_keeps_successes_and_reports_blocked_drafts(self):
        with wf.database(self.path,True) as db:prepared_designer(db,1,5)
        author,reviewer=(self.as_user(i) for i in (5,6))
        base='projects/1/file-cards'
        blocked=self.call(author,base+'/upload?owner=5&category=bom',upload=('blocked.xlsx','',b'v1'))
        blocked_path=f'{base}/{blocked["id"]}'
        self.call(author,blocked_path+'/submit',{'version':1,'reviewer_id':6,'standardize':False})
        self.call(author,f'{base}/upload?owner=5&category=bom&file={blocked["id"]}&version=1',
                  upload=('blocked-v2.xlsx','',b'v2'))
        ready=self.call(author,base+'/upload?owner=5&category=bom',upload=('ready.xlsx','',b'v1'))
        result=self.call(author,f'{base}/batch-submit?owner=5&category=bom',
                         {'reviewer_id':6,'standardize':False},'POST')
        self.assertEqual(result['total'],2)
        self.assertEqual([item['id'] for item in result['submitted']],[ready['id']])
        self.assertEqual([(item['id'],item['version'],item['filename']) for item in result['failed']],
                         [(blocked['id'],2,'blocked-v2.xlsx')])
        self.assertIn('在审',result['failed'][0]['message'])
        self.assertEqual(next(f for area in self.call(reviewer,'state')['file_boards']['1']
                              for f in area['files'] if f['id']==ready['id'])['stage'],'reviewing')

    def test_uploaded_raster_cards_generate_scrollable_page_previews(self):
        from PIL import Image
        author=self.as_user(5)
        base='projects/1/file-cards'
        png=bytes.fromhex('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082')
        image=Image.new('RGB',(3,2),(225,42,24));jpeg=io.BytesIO();image.save(jpeg,format='JPEG')
        for name,content in [('stamp.png',png),('photo.jpg',jpeg.getvalue())]:
            upload=self.call(author,f'{base}/upload?owner=5&category=cost',upload=(name,'',content))
            preview=f'{base}/{upload["id"]}/versions/1/preview'
            info=self.call(author,preview)
            self.assertEqual(len(info['pages']),1)
            page=self.call(author,preview+'/1')
            self.assertTrue(page.startswith(b'\x89PNG\r\n\x1a\n'))

    def test_delete_only_private_card_versions(self):
        author,peer,reviewer=(self.as_user(i) for i in (5,4,6))
        base='projects/1/file-cards'
        def upload(name,extra=''):
            if not extra:
                with wf.database(self.path,True) as db:return {'id':saved_card(db,1,5,'input',name,name.encode())}
            return self.call(author,base+'/upload?owner=5&category=input'+extra,upload=(name,'',name.encode()))
        fid=upload('first.txt')['id']; path=f'{base}/{fid}'; versions=path+'/versions/'
        def revise(name,current):return upload(name,f'&file={fid}&version={current}')['version']
        self.call(peer,versions+'1',method='DELETE',expected=404)
        self.call(self.owner,versions+'1',method='DELETE',expected=404)
        self.call(author,path+'/submit',{'version':1,'reviewer_id':6})
        self.call(author,versions+'1',method='DELETE',expected=409)
        self.call(reviewer,path+'/decision',{'version':1,'decision':'return','note':'补充'})
        self.call(author,versions+'1',method='DELETE',expected=409)
        self.assertEqual(revise('draft2.txt',1),2);self.assertEqual(revise('release.txt',2),3)
        self.call(author,path+'/submit',{'version':3,'reviewer_id':6});self.call(author,versions+'2',method='DELETE')
        self.assertEqual(self.call(reviewer,versions+'3'),b'release.txt')
        self.assertEqual(revise('private.txt',3),4)
        self.assertEqual(self.call(author,versions+'4',method='DELETE')['current_version'],3)
        self.call(reviewer,path+'/decision',{'version':3,'decision':'approve'}); self.call(author,versions+'3',method='DELETE',expected=409)
        self.assertEqual(revise('next.txt',3),5);self.call(author,versions+'4',method='DELETE',expected=404)
        self.call(author,versions+'5',method='DELETE'); self.assertEqual(self.call(peer,versions+'3'),b'release.txt')
        self.assertEqual([v['version'] for v in self.call(author,path)['versions']],[3,1])
        solo=upload('solo.txt')['id']; solo_path=f'{base}/{solo}/versions/1'
        self.assertIsNone(self.call(author,solo_path,method='DELETE')['current_version']); self.call(author,solo_path,expected=404)
        replacement=upload('solo.txt')['id'];self.assertNotEqual(solo,replacement)
        self.call(author,solo_path,method='DELETE',expected=404)
        self.assertEqual(self.call(author,f'{base}/{replacement}/versions/1'),b'solo.txt')
        # Either delete or submit can win, but a stale delete must never erase a submitted version.
        other_session=self.as_user(5); start=threading.Barrier(2)
        def race(client,endpoint,data,method):
            start.wait(timeout=5)
            return client.request('/api/'+endpoint,data,method)[0]
        result_path=f'{base}/{replacement}'
        with ThreadPoolExecutor(max_workers=2) as pool:
            deletion=pool.submit(race,author,result_path+'/versions/1',None,'DELETE')
            submission=pool.submit(race,other_session,result_path+'/submit',{'version':1,'reviewer_id':6},'POST')
            outcome=(deletion.result(),submission.result())
        self.assertIn(outcome,((200,404),(409,200)))
        self.call(author,result_path+'/versions/1',expected=404 if outcome[0]==200 else 200)
        with wf.database(self.path,True) as db:
            db.execute("UPDATE projects SET status='closed' WHERE id=1")
        self.call(author,versions+'3',method='DELETE',expected=409)

    def test_directory_combines_tasks_only_along_reporting_lines(self):
        with wf.database(self.path, write=True) as db:
            db.execute("UPDATE members SET role='admin',team='电气',manager_id=1 WHERE id IN (8,10)")
            db.execute('UPDATE members SET manager_id=10 WHERE id=2')
            db.execute('UPDATE members SET manager_id=8 WHERE id=3')
        designer, lead, manager = (self.as_user(uid) for uid in (4,2,10))
        peer_lead, peer_manager = self.as_user(3), self.as_user(8)

        def stats(client):
            return next(n for n in self.call(client,'state')['org']['nodes'] if n['id']==4)

        baseline = stats(self.owner)
        project_tasks = self.call(self.owner,'members/4')['tasks']
        self.assertTrue(project_tasks)
        undated = self.call(designer,'personal-tasks',{'title':'准备交底材料'})['id']
        late = self.call(designer,'personal-tasks',{'title':'核对现场尺寸','due_at':'2001-01-01'})['id']
        for supervisor in (self.owner,manager,lead):
            node = stats(supervisor)
            self.assertEqual(node['open_tasks'],baseline['open_tasks']+2)
            self.assertEqual(node['late_tasks'],baseline['late_tasks']+1)
            self.assertEqual(node['open_personal_tasks'],2)
            self.assertEqual(node['projects'],baseline['projects'])
            detail = self.call(supervisor,'members/4')
            self.assertEqual([t['id'] for t in detail['personal_tasks']],[late,undated])
            self.assertEqual(self.call(supervisor,'state')['personal_tasks'],[])
            self.call(supervisor,f'personal-tasks/{late}',{'title':'越权修改'},'PATCH',404)
        self.assertEqual(self.call(self.owner,'members/4')['tasks'],project_tasks)
        self.assertEqual(stats(peer_manager)['open_tasks'],baseline['open_tasks'])
        self.assertEqual(self.call(peer_manager,'members/4')['personal_tasks'],[])
        self.call(peer_lead,'members/4',expected=403)
        self.call(designer,'members/4',expected=403)
        self.call(designer,f'personal-tasks/{late}',{'status':'done'},'PATCH')
        node = stats(lead)
        self.assertEqual((node['open_personal_tasks'],node['late_tasks'],node['done_tasks']),
                         (1,baseline['late_tasks'],baseline['done_tasks']+1))
        self.assertEqual([t['id'] for t in self.call(manager,'members/4')['personal_tasks']],[undated])
        with wf.database(self.path, write=True) as db:
            db.execute('UPDATE members SET manager_id=3 WHERE id=4')
        self.assertEqual(self.call(manager,'members/4')['personal_tasks'],[])
        self.call(lead,'members/4',expected=403)
        self.assertEqual(stats(peer_manager)['open_personal_tasks'],1)
        self.assertEqual(self.call(peer_lead,'members/4')['personal_tasks'][0]['id'],undated)

    def test_discipline_directory_and_general_search(self):
        from unittest.mock import patch
        electrical, mechanical = self.as_user(4), self.as_user(5)
        def category(client):
            return self.call(client,'state')['user']['category']
        self.assertEqual(category(electrical),'电气设计')
        self.assertEqual(category(mechanical),'机械设计')
        route='/tools/drawings/test/'
        with patch('server.urllib.request.urlopen') as remote:
            reply=remote.return_value.__enter__.return_value
            reply.read.return_value=b'catalog'; reply.status=200; reply.headers={'Content-Type':'text/plain'}
            self.assertEqual(electrical.request(route)[0],403)
            self.assertEqual(electrical.request(route,method='HEAD')[0],403)
            remote.assert_not_called()
            for viewer in (mechanical,self.owner,self.as_user(2)):
                self.assertEqual(viewer.request(route),(200,b'catalog'))
            self.call(self.owner,'members/5',{'discipline':'暖通设计'},'PATCH')
            self.assertEqual(category(mechanical),'暖通设计')
            self.assertEqual(mechanical.request(route)[0],403)
            self.call(electrical,'members/4',{'discipline':'机械设计'},'PATCH',403)
            self.call(self.owner,'members/4',{'discipline':'管理员'},'PATCH',400)
            self.call(self.owner,'members/5',{'team':'机械二组'},'PATCH')
            wf.initialize(self.path,True)
            self.assertEqual(category(mechanical),'暖通设计')
            self.call(self.owner,'members/5',{'role':'lead'},'PATCH')
            self.assertEqual(category(mechanical),'管理员')
            self.assertEqual(mechanical.request(route)[0],200)
            self.call(self.owner,'members/5',{'role':'member'},'PATCH')
            self.assertEqual(category(mechanical),'暖通设计')
            self.assertEqual(mechanical.request(route)[0],403)
            self.call(mechanical,'logout',{})
            self.assertEqual(mechanical.request(route)[0],401)

    def test_overview_deadlines_workload_and_personal_preferences(self):
        boss, member = self.as_user(1), self.as_user(4)
        payload = dict(code='BOARD',name='概览测试',status='active',due_at='2028-02-29')
        p = self.call(boss,'projects',payload)['id']
        self.call(boss,f'projects/{p}',{**payload,'due_at':'2027-02-29'},'PATCH',400)
        t = self.call(boss,'tasks',dict(project_id=p,assignee_ids=[4],title='校核',due_at='2028-02-20',status='pending'))['id']
        st = self.call(member,'state')
        self.assertEqual(next(x['due_at'] for x in st['projects'] if x['id']==p),'2028-02-29')
        self.assertEqual(next(x['status'] for x in st['tasks'] if x['id']==t),'pending')
        self.call(member,f'tasks/{t}',{'status':'progress','progress':35},'PATCH')
        self.call(member,f'tasks/{t}',{'status':'progress','progress':100},'PATCH',400)
        with wf.database(self.path, write=True) as db:
            db.execute('UPDATE members SET overview_prefs=? WHERE id=4',
                       (json.dumps({'shortcuts':['attendance','bom']}),))
        snapshot = self.call(member,'state')
        self.assertEqual(snapshot['overview_prefs']['shortcuts'],['bom'])
        self.assertNotIn('attendance',[module['id'] for module in snapshot['modules']])
        self.call(member,'overview/preferences',{'shortcuts':['attendance']},'PATCH',400)
        self.call(member,'overview/preferences',{'weights':{str(p):1.4}},'PATCH')
        self.call(member,'overview/preferences',{'shortcuts':['bom']},'PATCH')
        self.call(member,'overview/preferences',{'weights':{'999999':1}},'PATCH',400)
        st = self.call(member,'state')
        self.assertEqual(next(x['progress'] for x in st['tasks'] if x['id']==t),35)
        self.assertEqual(st['overview_prefs'],{'weights':{str(p):1.4},'shortcuts':['bom']})
        self.assertEqual(self.call(boss,'state')['overview_prefs'],{})
        self.call(member,f'tasks/{t}',{'status':'done'},'PATCH')
        self.assertEqual(next(x['progress'] for x in self.call(member,'state')['tasks'] if x['id']==t),100)

    def test_personal_pet_choice_and_asset_visibility(self):
        from unittest.mock import patch
        slug = 'test-companion'
        sender, colleague = self.as_user(2), self.as_user(3)
        with patch('pet_skins.download', return_value=(slug,'Test','Author','Test license',b'atlas')) as download:
            command = 'npx --yes @legeling/codex-pet install '+slug
            self.call(sender,'pets/install',{'source':command})
            self.call(sender,'pets/install',{'source':slug})
            download.assert_called_once_with(slug)
        before = self.call(sender,'state')['revision']
        self.call(sender,'pets/select',{'slug':slug})
        self.assertEqual(self.call(sender,'state?since='+before)['user']['pet_slug'],slug)
        self.assertEqual(self.call(self.as_user(2),'pets')['selected'],slug)
        self.assertEqual(self.call(sender,f'pets/{slug}/atlas'),b'atlas')
        self.assertEqual(self.call(colleague,'pets'),{'items':[],'selected':''})
        self.call(sender,'pets/size',{'size':125})
        self.assertEqual(self.call(self.as_user(2),'state')['user']['pet_size'],125)
        self.assertEqual(self.call(colleague,'state')['user']['pet_size'],100)
        self.call(sender,'pets/size',{'size':99},expected=400)
        self.call(colleague,f'pets/{slug}/atlas',expected=404)
        self.call(colleague,'pets/select',{'slug':slug},expected=404)
        self.call(sender,'pets/select',{'slug':''})
        self.assertEqual(self.call(sender,'state')['user']['pet_slug'],'')
        self.call(sender,'pets/install',{'source':'unrecognized program'},expected=400)

    def project(self, **extra):
        return dict(code='QA-001', name='验收新项目', description='首版测试', status='active', **extra)

    def test_private_directory_developer_assigns_business_roles(self):
        path = self.root / 'private.sqlite3'
        wf.initialize(path, False)
        with wf.database(path, write=True) as db:
            for name, role in [('Dev', 'developer'), ('Aaa', 'member'), ('Bbb', 'member'), ('Ccc', 'member')]:
                wf.create_member(db, dict(username=name.lower(), name=name, team='QA', role=role))
        url = self.serve(path, False)
        dev, ordinary = Client(url), Client(url)
        self.assertIsNone(self.call(dev, 'session')['user'])
        self.call(dev, 'login', {'username': 'Dev'})
        self.call(ordinary, 'login', {'username': 'bbb'})
        self.assertEqual(len(self.call(dev, 'state')['org']['nodes']), 4)
        self.call(ordinary, 'members/4', {'role': 'lead'}, 'PATCH', expected=403)
        self.call(dev, 'projects', self.project(), expected=403)
        self.call(dev, 'members/2', {'role': 'owner'}, 'PATCH')
        self.call(dev, 'members/3', {'role': 'owner'}, 'PATCH', expected=409)
        self.call(dev, 'members/3', {'role': 'admin'}, 'PATCH')
        self.call(dev, 'members/4', {'role': 'lead'}, 'PATCH')
        self.call(ordinary, 'members/1', {'active': 0}, 'PATCH', expected=403)
        self.call(ordinary, 'members/1', {}, 'DELETE', expected=409)
        self.call(ordinary, 'members/4', {'role': 'developer'}, 'PATCH', expected=400)
        self.call(dev, 'members', dict(name='Copy', username='copy', team='QA', role='developer'), expected=400)
        self.call(ordinary, 'projects', self.project(reviewer_id=4, approver_id=2, stamper_id=3))
        self.call(dev, 'members/2', {'role': 'member'}, 'PATCH', expected=409)
        wf.initialize(path, False)
        with wf.database(path) as db:
            self.assertEqual([r[0] for r in db.execute('SELECT role FROM members ORDER BY id')],
                             ['developer', 'owner', 'admin', 'lead'])

    def new_task(self, client, project_id, assignees, parent_id=None, due='2099-11-28', expected=200):
        return self.call(client, 'tasks', dict(project_id=project_id, title='核对尺寸', description='文字派工内容',
                                              assignee_ids=assignees, due_at=due, parent_id=parent_id), expected=expected)

    def test_project_create_edit_member_view_and_persistence(self):
        project_id = self.call(self.owner, 'projects', self.project())['id']
        self.call(self.owner, 'projects', self.project(), expected=409)
        self.call(self.owner, 'projects/' + str(project_id), {**self.project(), 'description': '补充客户修改要求'}, 'PATCH')
        task_id = self.new_task(self.owner, project_id, [6])['id']
        self.call(self.owner, 'projects/' + str(project_id), {**self.project(), 'status': 'closed'}, 'PATCH', expected=409)
        with wf.database(self.path) as db:
            self.assertEqual(wf.one(db, 'projects', project_id)['description'], '补充客户修改要求')
        member = self.call(self.owner, 'members/6')
        self.assertIn(project_id, {p['id'] for p in member['projects']})
        self.assertTrue(any(t['id'] == task_id for t in member['tasks']))
        chen = self.as_user(6)
        self.call(chen, 'members/6', expected=403)
        self.call(chen, f'tasks/{task_id}', {'status': 'done'}, 'PATCH')
        self.call(self.owner, 'projects/' + str(project_id), {**self.project(), 'status': 'closed'}, 'PATCH')
        self.assertNotIn(project_id, {p['id'] for p in self.call(self.owner, 'members/6')['projects']})
        wf.initialize(self.path, True)
        self.assertTrue(any(p['id'] == project_id for p in self.call(self.owner, 'state')['projects']))

    def test_project_membership_for_first_level_admin(self):
        with wf.database(self.path, write=True) as db:
            db.execute("UPDATE members SET role='admin' WHERE id=8")
        manager = self.as_user(8)
        project = self.call(self.owner, 'projects', self.project())['id']
        task = self.new_task(self.owner, project, [7])['id']
        def projects(client):
            return {p['id'] for p in self.call(client, 'state')['projects']}
        self.assertIn(project, projects(self.owner))
        self.assertIn(project, projects(self.as_user(7)))
        self.assertNotIn(project, projects(manager))
        self.assertNotIn(task, {t['id'] for t in self.call(manager, 'state')['tasks']})
        self.assertNotIn(project, {p['id'] for p in self.call(manager, 'members/7')['projects']})
        self.call(manager, f'projects/{project}/progress', {'progress': 40}, 'PATCH', expected=404)
        self.call(manager, f'projects/{project}', self.project(), 'PATCH', expected=404)
        self.call(manager, f'projects/{project}', {'confirm': 'QA-001'}, 'DELETE', expected=404)
        self.call(manager, 'drawings/1', expected=404)
        created = self.call(manager, 'projects', {**self.project(), 'code': 'QA-OWN'})['id']
        self.assertIn(created, projects(manager))
        self.new_task(self.owner, project, [8])
        self.assertIn(project, projects(manager))
        self.assertIn(task, {t['id'] for t in self.call(manager, 'state')['tasks']})

    def test_author_can_reupload_while_in_review(self):
        author, checker = self.as_user(4), self.as_user(2)
        drawing_id = self.create_drawing(author, None)
        path = f'drawings/{drawing_id}'
        self.call(author, path + '/upload?version=0', upload=('v1.dxf', '', b'0\nEOF\n'))
        draft = self.call(author, path)
        self.assertEqual((draft['drawing']['status'], draft['signatures']), ('draft', []))
        self.call(checker, path + '/submit', {'version':1}, expected=403)
        self.call(author, path + '/submit', {'version':1,'checker_id':2,'reviewer_id':6})
        detail = self.call(author, path)['drawing']
        self.assertEqual(detail['status'], 'checking')
        # 待标准化时设计人常规提交入口关闭，但保留「上传新版本」入口
        self.assertFalse(detail['can_submit'])
        self.assertTrue(detail['can_reupload'])
        self.call(author, path + '/upload?version=1', upload=('v2.dxf', '图纸有误，重新上传', b'0\nSECTION\n0\nEOF\n'))
        self.assertEqual(self.call(author,path)['drawing']['status'],'draft')
        self.call(author, path + '/submit', {'version':1}, expected=409)
        self.call(author, path + '/submit', {'version':2,'checker_id':2,'reviewer_id':6})
        self.call(author, path + '/submit', {'version':2}, expected=409)
        result = self.call(author, path)['drawing']
        self.assertEqual(result['version'], 2)
        self.assertEqual(result['status'], 'checking')
        # 审批人没有上传入口，版本流水保留
        self.assertFalse(self.call(checker, path)['drawing']['can_reupload'])
        self.assertEqual([v['version'] for v in self.call(author, path)['versions']], [2, 1])

    def batch(self, client, project_id, name, content, *, note='', folder='', root='', checker=2,
              reviewer=6, approver='', stamper=3, expected=200):
        with wf.database(self.path, True) as db:
            prepared_designer(db, project_id, client.user_id)
        query = (f'project={project_id}&checker={checker}&reviewer={reviewer}'
                 f'&approver={approver}&stamper={stamper}&note={quote(note)}')
        if root:
            plan = self.call(client,'sets/prepare',dict(project_id=project_id,checker_id=checker,root=root,
                             files=[dict(name=name,folder=folder,size=len(content))]))
            query += '&batch='+plan['token']
        return self.call(client, 'drawings/batch?' + query, upload=(name, note, content),
                         folder=folder, root=root, expected=expected)

    def test_folder_batch_creates_versions_and_skips_duplicates(self):
        author = self.as_user(4)
        first = self.batch(author, 1, '支架.dwg', b'AC1032' + b'A' * 512, folder='焊接件')
        self.assertEqual(first['action'], 'created')
        self.assertEqual(first['code'], '支架')
        # 同一份内容再传一次不会堆版本
        self.assertEqual(self.batch(author, 1, '支架.dwg', b'AC1032' + b'A' * 512)['action'], 'unchanged')
        # 内容变了：自动升版，来源目录保留
        changed = self.batch(author, 1, '支架.dwg', b'AC1032' + b'B' * 512)
        self.assertEqual((changed['action'], changed['version']), ('versioned', 2))
        self.assertFalse(changed['restarted'])
        detail = self.call(author, f"drawings/{changed['drawing_id']}")
        self.assertEqual(detail['drawing']['folder'], '焊接件')
        self.assertEqual([v['version'] for v in detail['versions']], [2, 1])
        # 不是设计人：同名图号跳过，不覆盖别人的图
        skipped = self.batch(self.as_user(6), 1, '支架.dwg', b'AC1032' + b'C' * 512)
        self.assertEqual(skipped['action'], 'skipped')
        self.assertEqual(self.call(author, f"drawings/{changed['drawing_id']}")['drawing']['version'], 2)
        # 一个文件一张图纸
        self.assertEqual(self.batch(author, 1, '底座.dwg', b'AC1032' + b'D' * 64)['action'], 'created')
        codes = {d['code'] for d in self.call(author, 'state')['drawings']}
        self.assertTrue({'支架', '底座'} <= codes)
        # 不同子目录里的同名图是两张图纸
        self.assertEqual(self.batch(author, 1, '底板.dwg', b'AC1032' + b'E' * 64, folder='部件A')['action'], 'created')
        self.assertEqual(self.batch(author, 1, '底板.dwg', b'AC1032' + b'F' * 64, folder='部件B')['action'], 'created')
        codes = {d['code'] for d in self.call(author, 'state')['drawings']}
        self.assertIn('底板 (2)', codes)
        # 非图纸格式直接拒绝
        self.batch(author, 1, '说明.txt', b'hello', expected=400)

    def wait_job(self, client, job_id, timeout=60):
        deadline = time.time() + timeout
        while time.time() < deadline:
            job = self.call(client, f'stamp-jobs/{job_id}')
            if job['state'] != 'running':
                return job
            time.sleep(0.05)
        self.fail('盖章任务超时')

    def test_folder_is_one_package_reviewed_and_stamped_together(self):
        author, checker, reviewer, stamper = [self.as_user(i) for i in (4, 2, 6, 9)]
        files = [('支架.dwg', b'AC1032' + b'A' * 128), ('底座.dwg', b'AC1032' + b'B' * 128),
                 ('面板.dwg', b'AC1032' + b'C' * 128)]
        outcomes = [self.batch(author, 1, name, blob, root='检测工站图纸') for name, blob in files]
        self.assertTrue(all(item['action'] == 'created' for item in outcomes), outcomes)
        set_id = outcomes[0]['set_id']
        self.assertTrue(set_id)
        self.assertEqual({item['set_id'] for item in outcomes}, {set_id})
        # 一个文件夹＝一个图纸包：包内图纸先保持草稿，等整包提交
        state = self.call(author, 'state')
        package = next(s for s in state['sets'] if s['id'] == set_id)
        self.assertEqual((package['name'], package['count'], package['status']), ('检测工站图纸', 3, 'draft'))
        self.assertEqual({d['status'] for d in state['drawings'] if d['set_id'] == set_id}, {'draft'})
        detail = self.call(author, f'sets/{set_id}')
        self.assertEqual(len(detail['drawings']), 3)
        self.assertTrue(detail['set']['can_submit'])
        # 只有包的设计人可以整包提交；标准化员在提交前没有可审的
        self.call(checker, f'sets/{set_id}/submit', {}, expected=403)
        self.call(author, f'sets/{set_id}/submit', {}, expected=409)
        self.call(author, f"drawings/{detail['drawings'][0]['id']}/submit", {'version':1}, expected=409)
        self.assertEqual(self.call(author, f'sets/{set_id}/submit', {'revision':detail['set']['revision'],'checker_id':2,'reviewer_id':6})['count'], 3)
        state = self.call(author, 'state')
        self.assertEqual(next(s for s in state['sets'] if s['id'] == set_id)['status'], 'checking')
        self.assertEqual({d['status'] for d in state['drawings'] if d['set_id'] == set_id}, {'checking'})
        # 包内图纸不再单独审签，主任工程师签一次＝整包三张
        drawing_id = detail['drawings'][0]['id']
        self.assertFalse(self.call(checker, f'drawings/{drawing_id}')['drawing']['can_decide'])
        self.call(checker, f'drawings/{drawing_id}/decision',
                  dict(decision='approve', note='', version=1, stage='checking'), expected=403)
        self.call(checker, f'sets/{set_id}/decision',dict(decision='approve',stage='checking'),expected=409)
        self.publish_preview(*(sheet['id'] for sheet in detail['drawings']))
        self.assertEqual(self.call(checker, f'sets/{set_id}/decision',
                                   dict(decision='approve', note='整包标准化通过', stage='checking')),
                         {'status': 'reviewing', 'count': 3})
        self.call(reviewer,f'sets/{set_id}/decision',dict(decision='approve',stage='reviewing'),expected=409)
        self.publish_preview(*(sheet['id'] for sheet in detail['drawings']))
        self.call(reviewer, f'sets/{set_id}/decision', dict(decision='approve', note='同意', stage='reviewing'))
        self.call(self.owner, f'sets/{set_id}/decision',dict(decision='approve',stage='approving'))
        self.assertEqual(next(s for s in self.call(stamper, 'state')['sets'] if s['id'] == set_id)['status'],
                         'awaiting_stamp')
        # 转换没完成时必须拦下：否则整包盖完，几张图只有凭据、PDF 里没章
        with wf.database(self.path,True) as db:
            db.execute("UPDATE drawing_versions SET pdf_state='pending',pdf=NULL WHERE drawing_id=?",(drawing_id,))
        self.call(stamper, f'sets/{set_id}/stamp',
                  {'reference': 'SEAL-PKG-1', 'note': '整包盖章', 'pages': 'all', 'size': 0.16}, expected=409)
        # 转换彻底卡死（超过等待窗口）时放行，把没预览的按「只登记凭据」处理
        with wf.database(self.path, write=True) as db:
            db.execute("UPDATE drawing_versions SET pdf_state='pending',submitted_at=? WHERE drawing_id IN "
                       "(SELECT id FROM drawings WHERE set_id=?)",
                       ((wf.datetime.now() - wf.timedelta(hours=2)).isoformat(timespec='seconds'), set_id))
        self.call(stamper, f'sets/{set_id}/stamp',{'reference':'SEAL-PKG-1'},expected=409)
        state = self.call(stamper, 'state')
        self.assertEqual(next(s for s in state['sets'] if s['id'] == set_id)['status'], 'awaiting_stamp')
        self.call(stamper,f'sets/{set_id}/bundle.pdf',expected=409)

    def test_project_stamp_seals_every_cleared_sheet(self):
        author, checker, reviewer, stamper = [self.as_user(i) for i in (4, 2, 6, 9)]
        with wf.database(self.path, True) as db:
            prepared_designer(db, 1, author.user_id)
        for code in ('QA-P1', 'QA-P2'):
            drawing_id = self.call(author, 'drawings', dict(project_id=1, code=code, title=code, description='',
                                                            checker_id=2, reviewer_id=6, approver_id=None,
                                                            stamper_id=3))['id']
            self.upload_for_review(author, f'drawings/{drawing_id}', (f'{code}.dxf', '', b'0\nEOF\n'))
            self.publish_preview(drawing_id)
            self.call(checker, f'drawings/{drawing_id}/decision',
                      dict(decision='approve', note='', version=1, stage='checking'))
            self.publish_preview(drawing_id)
            self.call(reviewer, f'drawings/{drawing_id}/decision',
                      dict(decision='approve', note='', version=1, stage='reviewing'))
            self.approve(self.owner,drawing_id,'approving')
            with wf.database(self.path,True) as db:
                wf.set_version_pdf(db,drawing_id,1,'failed',None,0)
        self.call(stamper,'projects/1/stamp',{'reference':'SEAL-PRJ-1'},expected=409)
        statuses = {d['code']: d['status'] for d in self.call(stamper, 'state')['drawings']}
        self.assertEqual((statuses['QA-P1'], statuses['QA-P2']), ('awaiting_stamp', 'awaiting_stamp'))
        # 非盖章人不能发起整批盖章
        self.call(author, 'projects/1/stamp', {'reference': 'X', 'pages': 'all', 'size': 0.16}, expected=409)

    def test_reuploading_a_folder_adopts_legacy_single_sheets(self):
        author = self.as_user(4)
        for name in ('旧图A.dwg', '旧图B.dwg'):
            self.assertEqual(self.batch(author, 1, name, b'AC1032' + name.encode())['action'], 'created')
        state = self.call(author, 'state')
        self.assertFalse([d for d in state['drawings'] if d['code'].startswith('旧图') and d['set_id']])
        # 重新上传同一个文件夹：老的单张图并入图纸包，不产生重复图号
        first = self.batch(author, 1, '旧图A.dwg', b'AC1032' + '旧图A.dwg'.encode(), root='历史图纸')
        self.batch(author, 1, '旧图B.dwg', b'AC1032' + '旧图B.dwg'.encode(), root='历史图纸')
        state = self.call(author, 'state')
        package = next(s for s in state['sets'] if s['id'] == first['set_id'])
        self.assertEqual(package['count'], 2)
        self.assertEqual(sorted(d['code'] for d in state['drawings'] if d['set_id'] == first['set_id']),
                         ['旧图A', '旧图B'])
        self.assertFalse([d['code'] for d in state['drawings']
                          if not d['set_id'] and d['code'].startswith('旧图')])
        events = self.call(author, f"drawings/{first['drawing_id']}")['events']
        self.assertIn('adopted', [e['action'] for e in events])

    def test_drawing_metadata_edit_and_large_attachment(self):
        author = self.as_user(4)
        drawing_id = self.create_drawing(author, None)
        path = f'drawings/{drawing_id}'
        self.call(author, path, dict(code='QA-D-1', title='改过的名称', description=''), 'PATCH')
        self.assertEqual(self.call(author, path)['drawing']['code'], 'QA-D-1')
        # 25 MB 上限已取消：26 MB 的 DWG 也能提交
        big = b'AC1032' + b'0' * (26 * 1024 * 1024)
        self.upload_for_review(author, path, ('总装.dwg', '大文件', big))
        self.assertEqual(self.call(author, path)['drawing']['version'], 1)
        # 文件夹上传的图号来自文件名，审签中也允许本人纠正；其他人不行
        self.call(author, path, dict(code='QA-D-2', title='审签中改名', description=''), 'PATCH')
        self.assertEqual(self.call(author, path)['drawing']['code'], 'QA-D-2')
        self.call(self.as_user(2), path, dict(code='QA-D-3', title='x', description=''), 'PATCH', expected=403)

    def test_project_progress_is_read_only_and_no_client_field(self):
        # 项目状态只有进行中/已关闭，「暂停」不再接受
        self.call(self.owner, 'projects', {**self.project(), 'status': 'on_hold'}, expected=400)
        # 客户字段已取消：提交了也不会落库
        project_id = self.call(self.owner, 'projects', {**self.project(), 'client': '不该保存的客户'})['id']
        with wf.database(self.path) as db:
            row = wf.one(db, 'projects', project_id)
            self.assertEqual(row['client'], '')
            self.assertEqual(row['progress'], 0)

        def progress_of(client):
            return next(p for p in self.call(client, 'state')['projects'] if p['id'] == project_id)['progress']

        self.call(self.owner, f'projects/{project_id}/progress', {'progress': 40}, 'PATCH',expected=409)
        self.assertEqual(progress_of(self.owner), 0)
        task_id = self.new_task(self.owner, project_id, [6])['id']
        self.call(self.as_user(6), f'projects/{project_id}/progress', {'progress': 100}, 'PATCH',expected=409)
        self.assertEqual(progress_of(self.as_user(6)), 0)
        self.call(self.as_user(7), f'projects/{project_id}/progress', {'progress': 20}, 'PATCH', expected=404)

        # 已归档项目锁定进度
        self.call(self.as_user(6), f'tasks/{task_id}', {'status': 'done'}, 'PATCH')
        self.call(self.owner, f'projects/{project_id}', {**self.project(), 'status': 'closed'}, 'PATCH')
        self.call(self.owner, f'projects/{project_id}/progress', {'progress': 60}, 'PATCH', expected=409)
        self.assertEqual(progress_of(self.owner), 0)

    def test_designer_progress_from_submitted_card_types(self):
        author, peer, boss = self.as_user(5), self.as_user(4), self.owner
        pid = self.call(boss,'projects',self.project(reviewer_id=6,approver_id=1,stamper_id=9))['id']
        self.new_task(boss,pid,[5,4])
        self.new_task(boss,pid,[5])
        base=f'projects/{pid}/file-cards'
        def progress(client):
            return next(p['progress'] for p in self.call(client,'state')['projects'] if p['id']==pid)
        def upload(category,name,extra=''):
            return self.call(author,f'{base}/upload?owner=5&category={category}{extra}',upload=(name,'',b'test'))['id']
        def submit(fid,version=1):
            self.call(author,f'{base}/{fid}/submit',{'version':version,'reviewer_id':6})
        with wf.database(self.path,True) as db:prepared_designer(db,pid,5)
        fid=upload('purchase','purchase.txt')
        self.assertEqual(progress(author),40)
        submit(fid)
        self.assertEqual(progress(author),49)
        self.call(self.as_user(6),f'{base}/{fid}/decision',{'version':1,'decision':'return','note':'补充'})
        upload('purchase','updated.txt',f'&file={fid}&version=1')
        self.assertEqual(progress(author),49)
        submit(fid,2)
        submit(upload('drawings','general.txt'))
        self.assertEqual(progress(author),85)
        def group(name):
            return self.call(author,base+'/groups',{'owner':5,'name':name})['id']
        g1,g2=group('布置图'),group('原理图')
        self.assertEqual(progress(author),49)
        for name in ['A.txt','B.txt']:
            submit(upload('drawings',name,f'&group={g1}'))
        self.assertEqual(progress(author),67)
        self.assertEqual(progress(peer),6)
        self.assertEqual(progress(boss),36.5)
        detail=self.call(boss,'members/5')['projects']
        self.assertEqual(next(p['progress'] for p in detail if p['id']==pid),67)
        g3=group('安装图')
        self.assertEqual(progress(author),61)
        submit(upload('drawings','C.txt',f'&group={g2}'))
        submit(upload('drawings','D.txt',f'&group={g3}'))
        submit(upload('bom','BOM.txt'))
        self.assertEqual(progress(author),94)
        submit(upload('output','output.txt'))
        self.assertEqual(progress(author),100)
        self.assertEqual(progress(boss),53)

    def test_hierarchy_parallel_assignment_and_access(self):
        project_id = self.call(self.owner, 'projects', self.project())['id']
        yuan_id, li_id = self.new_task(self.owner, project_id, [2, 3])['ids']
        chen_id, zhao_id, wang_id = self.new_task(self.owner, project_id, [6, 7, 8])['ids']
        yuan, li = self.as_user(2), self.as_user(3)
        # 演示目录没有可接收跨组申请抄送的一级管理员。
        self.new_task(yuan, project_id, [5], yuan_id,expected=409)
        self.new_task(yuan, project_id, [4], yuan_id, due='2099-11-29', expected=400)
        self.new_task(yuan, project_id, [5], expected=409)
        self.new_task(yuan, 1, [4], yuan_id, expected=400)
        child = self.new_task(yuan, project_id, [4], yuan_id)['id']
        li_child = self.new_task(li, project_id, [5], li_id)['id']
        self.assertIn(li_child, {t['id'] for t in self.call(self.as_user(5), 'state')['tasks']})
        self.call(yuan, f'tasks/{yuan_id}', {'status': 'done'}, 'PATCH', expected=409)
        zhang = self.as_user(4)
        tasks = self.call(zhang, 'state')['tasks']
        ids = {t['id'] for t in tasks if t['project_id'] == project_id}
        self.assertEqual(ids, {yuan_id, child})
        self.call(zhang, f'tasks/{child}', {'status': 'done'}, 'PATCH')
        self.call(yuan, f'tasks/{yuan_id}', {'status': 'done'}, 'PATCH')
        self.call(self.as_user(6), f'tasks/{chen_id}', {'status': 'progress'}, 'PATCH')
        seen = self.call(self.owner, 'state')['tasks']
        self.assertTrue({chen_id, zhao_id, wang_id, li_child} <= {t['id'] for t in seen})
        self.assertTrue(all(t['parent_id'] is None for t in seen if t['id'] in (chen_id, zhao_id, wang_id)))

    def test_received_task_keeps_manually_selected_status(self):
        project_id = self.call(self.owner, 'projects', self.project())['id']
        first_id, second_id = self.new_task(self.owner, project_id, [4, 5])['ids']
        designer = self.as_user(4)
        def dispatched():
            return {t['id']: t for t in self.call(self.owner, 'state')['tasks'] if t['project_id'] == project_id}
        created = dispatched()
        self.assertEqual([created[i]['status'] for i in (first_id, second_id)], ['progress', 'progress'])
        self.assertIsNone(created[first_id]['received_at'])
        self.call(designer, f'tasks/{first_id}', {'status': 'pending'}, 'PATCH')
        self.call(designer, f'tasks/{first_id}/receive', {})
        updated = dispatched()
        self.assertEqual(updated[first_id]['status'], 'pending')
        self.assertIsNotNone(updated[first_id]['received_at'])
        self.assertEqual(updated[second_id]['status'], 'progress')

    def test_individual_dispatch_and_approval(self):
        with wf.database(self.path, write=True) as db:
            db.execute("UPDATE members SET role='admin',manager_id=1 WHERE id=10")
            db.execute('UPDATE members SET manager_id=10 WHERE id=2')
            db.execute('UPDATE members SET manager_id=2 WHERE id=6')
        sender, approver, cc = [self.as_user(i) for i in (2,3,10)]
        project = self.call(self.owner,'projects',self.project())['id']
        parent = self.new_task(self.owner,project,[2])['id']
        jobs = [dict(assignee_id=i,title=f'图纸 {i}',description=f'说明 {i}',due_at=f'2099-11-0{i}') for i in (4,5,6)]
        body = dict(project_id=project,parent_id=parent,assignments=jobs,cc_id=1,approver_id=2)
        self.call(sender,'tasks',{**body,'assignments':jobs+[jobs[0]]},expected=400)
        self.call(sender,'tasks',{**body,'assignments':jobs+[{**jobs[0],'assignee_id':7,'due_at':'2099-12-01'}]},expected=400)
        self.call(sender,'tasks',{**body,'assignments':jobs+[{**jobs[0],'assignee_id':7}]},expected=409)
        initial = self.call(sender,'state')
        self.assertFalse(initial['dispatch_requests'])
        self.assertEqual([t['id'] for t in initial['tasks'] if t['project_id']==project],[parent])
        result = self.call(sender,'tasks',body)
        self.assertEqual(len(result['ids']),2)
        request_id, = result['request_ids']
        path = f'dispatch-requests/{request_id}/decision'
        req, = self.call(approver,'state')['dispatch_requests']
        self.assertEqual((req['approver_id'],req['cc_id'],req['title'],req['task_id']),(3,10,'图纸 5',None))
        self.assertFalse(self.call(self.as_user(5),'state')['dispatch_requests'])
        for client in (approver, cc, self.as_user(5)):
            self.assertNotIn(project, [p['id'] for p in self.call(client,'state')['projects']])
        self.assertEqual(self.call(cc,'state')['dispatch_requests'][0]['status'],'pending')
        self.call(cc,path,{'decision':'approve'},expected=403)
        self.call(approver,path,{'decision':'reject'},expected=400)
        def approve(_):
            return self.as_user(3).request('/api/'+path,{'decision':'approve'})[0]
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(approve,range(2))),[200,409])
        for job in jobs:
            tasks = self.call(self.as_user(job['assignee_id']),'state')['tasks']
            own, = [t for t in tasks if t['parent_id']==parent]
            self.assertEqual({k:own[k] for k in job},job)
            self.assertEqual(own['project_id'],project)
            self.assertEqual(own['status'], 'progress')

    def test_cross_group_cc_and_changed_supervisor(self):
        with wf.database(self.path,write=True) as db:
            db.execute("UPDATE members SET role='admin',manager_id=1 WHERE id IN (9,10)")
            db.execute("UPDATE members SET team='机械' WHERE id=9")
        sender, lead, boss = [self.as_user(i) for i in (9,2,3)]
        request_id, = self.new_task(sender,1,[5])['request_ids']
        item, = self.call(self.owner,'state')['dispatch_requests']
        self.assertEqual((item['approver_id'],item['cc_id']),(3,1))
        self.call(boss,f'dispatch-requests/{request_id}/decision',dict(decision='reject',note='请调整日期'))
        self.new_task(lead,1,[5],expected=400)
        body = dict(project_id=1,title='协调机械',assignee_ids=[5],due_at='2099-11-01',cc_id=10)
        self.call(lead,'tasks',{**body,'cc_id':4},expected=409)
        rid, = self.call(lead,'tasks',body)['request_ids']
        path = f'dispatch-requests/{rid}/decision'
        with wf.database(self.path,write=True) as db:
            db.execute('UPDATE members SET manager_id=9 WHERE id=5')
        self.call(boss,path,dict(decision='approve'),expected=409)
        self.call(lead,path,dict(decision='cancel'))
        with wf.database(self.path) as db:
            self.assertEqual([tuple(r) for r in db.execute('SELECT status,task_id FROM dispatch_requests ORDER BY id')], [('rejected',None),('cancelled',None)])

    def test_returned_dispatch_waits_for_requester_ack(self):
        with wf.database(self.path, write=True) as db:
            db.execute("UPDATE members SET role='admin',manager_id=1,team='机械' WHERE id=9")
        sender, approver, designer = [self.as_user(i) for i in (9,3,5)]
        rid, = self.new_task(sender,1,[5])['request_ids']
        path = f'dispatch-requests/{rid}'
        before = self.call(sender,'state')
        self.assertFalse(before['dispatch_requests'][0]['needs_ack'])
        self.call(sender,path+'/acknowledge',{},expected=409)
        self.call(approver,path+'/decision',dict(decision='reject',note='请调整日期'))
        returned = self.call(sender,'state?since='+before['revision'])
        item, = returned['dispatch_requests']
        self.assertTrue(item['needs_ack'])
        self.assertIsNone(item['acknowledged_at'])
        self.assertEqual(item['note'],'请调整日期')
        for observer in (approver,self.owner,designer):
            self.assertFalse(any(r['needs_ack'] for r in self.call(observer,'state')['dispatch_requests']))
            self.call(observer,path+'/acknowledge',{},expected=403)
        self.call(sender,path+'/acknowledge',{})
        after = self.call(sender,'state?since='+returned['revision'])
        record, = after['dispatch_requests']
        self.assertFalse(record['needs_ack'])
        self.assertTrue(record['acknowledged_at'])
        self.assertEqual((record['status'],record['note'],record['task_id']),('rejected','请调整日期',None))
        self.call(sender,path+'/acknowledge',{})
        self.assertEqual(self.call(self.as_user(9),'state')['revision'],after['revision'])

    def create_drawing(self, author, approver_id):
        with wf.database(self.path, True) as db:
            prepared_designer(db, 1, author.user_id)
        return self.call(author, 'drawings', dict(project_id=1, code='QA-D', title='测试图纸', description='测试版本',
                                                  checker_id=2, reviewer_id=6, approver_id=approver_id, stamper_id=3))['id']

    def approve(self, client, item, stage, version=1, expected=200, result='approve', note='通过'):
        return self.call(client, f'drawings/{item}/decision', dict(decision=result, note=note, version=version, stage=stage), expected=expected)

    def test_three_stage_return_resubmit_download_and_stamp(self):
        author, checker, reviewer, stamper = [self.as_user(id) for id in (4, 2, 6, 9)]
        drawing_id = self.create_drawing(author, None)
        path = f'drawings/{drawing_id}'
        data1 = b'0\nEOF\n\x80\x00\xff'
        data2 = b'0\nSECTION\n0\nEOF\n'
        self.call(author, path + '/upload?version=0', upload=('bad.exe', '', b'test'), expected=400)
        self.upload_for_review(author, path, ('原版.dxf', '初次提交', data1))
        self.call(self.as_user(8), path + '/versions/1/file', expected=404)
        self.approve(reviewer, drawing_id, 'checking', expected=403)
        self.call(stamper, path + '/stamp', {'reference': 'OLD', 'version': 1}, expected=403)
        self.publish_preview(drawing_id)
        self.approve(checker, drawing_id, 'checking')
        self.approve(reviewer, drawing_id, 'reviewing', result='return', note='', expected=400)
        self.approve(reviewer, drawing_id, 'reviewing', result='return', note='修正孔位')
        self.upload_for_review(author, path, ('修改版.dxf', '修正后复审', data2))
        self.approve(checker, drawing_id, 'checking', version=1, expected=409)
        self.publish_preview(drawing_id)
        self.approve(checker, drawing_id, 'checking', version=2)
        self.approve(reviewer, drawing_id, 'reviewing', version=2)
        self.approve(self.owner, drawing_id, 'approving', version=2)
        self.assertEqual(self.call(stamper, path)['drawing']['status'], 'awaiting_stamp')
        self.call(stamper, path + '/stamp', dict(reference='STAMP-002',version=2),expected=400)
        result = self.call(author, path)
        self.assertIsNone(result['drawing']['stamp_reference'])
        self.assertEqual(result['drawing']['status'], 'awaiting_stamp')
        self.assertEqual([v['filename'] for v in result['versions']], ['修改版.dxf', '原版.dxf'])
        self.assertEqual([e['action'] for e in result['events']], ['created', 'uploaded', 'submitted', 'checked', 'returned', 'uploaded', 'submitted', 'checked', 'reviewed', 'approved'])
        self.assertEqual(self.call(stamper, path + '/versions/1/file'), data1)
        self.assertEqual(self.call(stamper, path + '/versions/2/file'), data2)

    def test_four_stage_serializes_parallel_approvals(self):
        author, checker, reviewer = [self.as_user(id) for id in (4, 2, 6)]
        drawing_id = self.create_drawing(author, 1)
        path = f'drawings/{drawing_id}'
        self.upload_for_review(author, path, ('new.dwg', '', b'AC1032\x00test'))
        self.publish_preview(drawing_id)
        self.approve(checker, drawing_id, 'checking')
        self.approve(reviewer, drawing_id, 'reviewing')
        self.assertEqual(self.call(self.owner, path)['drawing']['status'], 'approving')
        approvers = [self.as_user(1), self.as_user(1)]
        signed = signature_fixture(self.owner,path,'approving')
        def decide(client):
            return client.request('/api/' + path + '/decision', {**signed,'decision': 'approve', 'stage': 'approving', 'version': 1})[0]
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(decide, approvers)), [200, 409])
        result = self.call(self.owner, path)
        self.assertEqual(result['drawing']['status'], 'awaiting_stamp')
        self.assertEqual(sum(e['action'] == 'approved' for e in result['events']), 1)

    def test_signatures_land_in_each_reviewer_cell(self):
        """每个审签人签在自己的格子里：设计、标准化、审核、批准各一条台账。"""
        author, checker, reviewer, approver = [self.as_user(i) for i in (4, 2, 6, 1)]
        drawing_id = self.create_drawing(author, 1)
        path = f'drawings/{drawing_id}'
        self.upload_for_review(author, path, ('签名测试.dwg', '', b'AC1032' + b'S' * 64))
        self.publish_preview(drawing_id)
        detail = self.call(author, path)
        self.assertEqual([(s['role'], s['name']) for s in detail['signatures']],
                         [('design', '张三')])
        self.approve(checker, drawing_id, 'checking')
        self.approve(reviewer, drawing_id, 'reviewing')
        self.approve(approver, drawing_id, 'approving')
        detail = self.call(approver, path)
        self.assertEqual([(s['role'], s['name']) for s in detail['signatures']],
                         [('design', '张三'), ('check', '袁组长'), ('review', '陈员工'), ('approve', '王总')])
        # 台账按版本隔离：重新提交的新版本只带设计一个人的签名
        self.upload_for_review(author, path, ('签名测试-v2.dwg', '改版', b'AC1032' + b'T' * 64))
        detail = self.call(author, path)
        self.assertEqual([(s['role'], s['name']) for s in detail['signatures']], [('design', '张三')])

    def test_review_uses_title_block_instead_of_revision_history(self):
        from pdf_tools import fitz
        author, checker, reviewer = [self.as_user(i) for i in (4, 2, 6)]
        drawing_id = self.create_drawing(author, 1)
        path = f'drawings/{drawing_id}'
        self.upload_for_review(author, path, ('frame.dwg', '', b'AC1032' + b'S' * 64))

        def preview(with_design):
            with fitz.open() as doc:
                for page_number in (1, 2):
                    page = doc.new_page(width=1190, height=842)
                    page.insert_text((248, 480), 'Designation', fontsize=8)
                    page.insert_text((210, 810), 'DESIGNED CHECKED APPROVED', fontsize=8)
                    for i, label in enumerate(('DESIGNED', 'CHECKED', 'REVIEWED', 'APP.')):
                        if i or with_design or page_number == 1:
                            page.insert_text((857, 770+i*14), label, fontsize=8)
                with wf.database(self.path, True) as db:
                    wf.set_version_pdf(db, drawing_id, 1, 'ready', doc.tobytes(), 2)

        preview(False)
        self.approve(checker, drawing_id, 'checking')
        payload = dict(decision='approve', stage='reviewing', version=1,
                       **signature_fixture(reviewer, path, 'reviewing'))
        error = self.call(reviewer, path + '/decision', payload, expected=409)
        self.assertIn('QA-D V1 第 2 页的设计栏', error['error'])
        detail = self.call(reviewer, path)
        self.assertEqual(detail['drawing']['status'], 'reviewing')
        self.assertEqual([s['role'] for s in detail['signatures']], ['design', 'check'])

        preview(True)
        self.call(reviewer, path + '/decision', payload)
        self.assertEqual(self.call(reviewer, path)['drawing']['status'], 'approving')
        with wf.database(self.path) as db:
            row = db.execute('SELECT sign_placements,signed_pdf FROM drawing_versions WHERE drawing_id=? AND version=1',
                             (drawing_id,)).fetchone()
        with fitz.open(stream=row['signed_pdf'], filetype='pdf') as doc:
            for i, page in enumerate(doc):
                placed = {p['role']: p for p in json.loads(row['sign_placements']) if p['page']==i}
                self.assertEqual(set(placed), {'design','check','review'})
                self.assertGreater(placed['design']['x'], 857)
                self.assertEqual(placed['review']['box'], payload['signature_sheets'][str(drawing_id)]['pages'][i])
                self.assertIn('张三', page.get_text(clip=fitz.Rect(857, 752, 960, 780)).replace(' ', ''))

    def test_author_can_repair_unrecognized_design_signature_before_review_advances(self):
        from pdf_tools import fitz
        author, checker, reviewer = [self.as_user(i) for i in (4, 2, 6)]
        drawing_id = self.create_drawing(author, None)
        path = f'drawings/{drawing_id}'
        with fitz.open() as doc:
            for _ in range(2):
                page = doc.new_page()
                page.insert_text((45, 60), 'QA drawing without a detectable design field')
                for i, label in enumerate(('CHECKED', 'REVIEWED', 'APPROVED')):
                    page.insert_text((360, 650 + i * 22), label, fontsize=12)
            source = doc.tobytes()
        self.call(author, path + '/upload?version=0', upload=('missing-design-field.pdf', '', source))
        with wf.database(self.path, True) as db:
            wf.set_version_pdf(db, drawing_id, 1, 'ready', source, 2)
        self.call(author, path + '/submit', {'version':1, 'checker_id':2, 'reviewer_id':6})
        self.assertTrue(self.call(author, path)['signature_repair'])

        design = signature_fixture(author, path, 'checking')
        design['signature_sheets'][str(drawing_id)]['pages'] = [[.24,.55,.38,.59] for _ in range(2)]
        self.call(checker, path + '/signature-positions', {'version':1, **design}, expected=403)
        self.call(author, path + '/signature-positions', {'version':1, **design})
        self.approve(checker, drawing_id, 'checking')
        self.approve(reviewer, drawing_id, 'reviewing')

        result = self.call(reviewer, path)
        self.assertEqual(result['drawing']['status'], 'approving')
        with wf.database(self.path) as db:
            version = db.execute('SELECT sign_missing,sign_placements FROM drawing_versions WHERE drawing_id=? AND version=1',
                                 (drawing_id,)).fetchone()
        self.assertEqual(json.loads(version['sign_missing']), [])
        self.assertEqual({(item['role'],item['page']) for item in json.loads(version['sign_placements'])},
                         {(role,page) for role in ('design','check','review') for page in range(2)})

    def test_package_review_signs_every_sheet(self):
        author, checker, reviewer = [self.as_user(i) for i in (4, 2, 6)]
        files = [('签A.dwg', b'AC1032' + b'A' * 64), ('签B.dwg', b'AC1032' + b'B' * 64)]
        outcomes = [self.batch(author, 1, name, blob, root='签审包') for name, blob in files]
        self.publish_preview(*(outcome['drawing_id'] for outcome in outcomes))
        set_id = outcomes[0]['set_id']
        self.call(author, f'sets/{set_id}/submit', {'revision':self.call(author,f'sets/{set_id}')['set']['revision'],'checker_id':2,'reviewer_id':6})
        self.call(checker, f'sets/{set_id}/decision', dict(decision='approve', note='', stage='checking'))
        self.call(reviewer, f'sets/{set_id}/decision', dict(decision='approve', note='', stage='reviewing'))
        rows = []
        for item in outcomes:
            detail = self.call(reviewer, f"drawings/{item['drawing_id']}")
            rows.append([(s['role'], s['name']) for s in detail['signatures']])
        self.assertEqual(rows, [[('design', '张三'), ('check', '袁组长'), ('review', '陈员工')]] * 2)

    def test_pdf_preview_state_and_stamp_geometry(self):
        zhang = self.as_user(4)
        drawing_id = self.create_drawing(zhang, None)
        self.upload_for_review(zhang, f'drawings/{drawing_id}', ('QA-D.dwg', '首版', b'0' * 256))
        detail = self.call(zhang, f'drawings/{drawing_id}')
        self.assertIsNone(detail['preview'])
        self.assertIn(detail['preview_state']['state'],('pending','failed'))
        self.assertFalse(detail['versions'][0]['has_pdf'])
        self.call(zhang, f'drawings/{drawing_id}/versions/1/pdf', expected=404)
        self.call(zhang, f'drawings/{drawing_id}/versions/1/pages/1', expected=404)
        # 预览只有本图纸的设计人可见
        self.call(self.as_user(7), f'drawings/{drawing_id}/versions/1/pdf', expected=404)

        # 模拟转换完成；不带 pdf 参数的状态更新不能清空已存 PDF
        with wf.database(self.path, write=True) as db:
            wf.set_version_pdf(db, drawing_id, 1, 'ready', b'%PDF-1.4 demo', 2)
            wf.set_version_pdf(db, drawing_id, 1, 'ready')
            stored = db.execute('SELECT pdf FROM drawing_versions WHERE drawing_id=? AND version=1',
                                (drawing_id,)).fetchone()['pdf']
            self.assertEqual(bytes(stored), b'%PDF-1.4 demo')
        detail = self.call(zhang, f'drawings/{drawing_id}')
        self.assertEqual(detail['preview'], {'version': 1, 'pages': 2, 'signRev': '', 'stamped': False})
        status, blob = zhang.request(f'/api/drawings/{drawing_id}/versions/1/pdf')
        self.assertEqual((status, blob), (200, b'%PDF-1.4 demo'))

        # 走完三级审签后嵌入带章 PDF
        checker=self.as_user(2)
        invalid = signature_fixture(checker,f'drawings/{drawing_id}','checking')
        self.assertEqual(checker.request(f'/api/drawings/{drawing_id}/decision',{**invalid,'version':1,'stage':'checking','decision':'approve'})[0],409)
        self.publish_preview(drawing_id)
        self.approve(checker, drawing_id, 'checking')
        self.approve(self.as_user(6), drawing_id, 'reviewing')
        self.approve(self.owner,drawing_id,'approving')
        with wf.database(self.path, write=True) as db, self.assertRaises(wf.Problem):
            wf.record_stamp(db, wf.one(db, 'members', 9), drawing_id,
                            dict(reference='SEAL-1', note='现场盖章', version=1),
                            None, dict(page=1, x=0.4, y=0.5, size=0.12))
        sun = self.as_user(9)
        detail = self.call(sun, f'drawings/{drawing_id}')
        self.assertFalse(detail['drawing']['has_stamped_pdf'])
        self.assertNotIn('stamped_pdf', detail['drawing'])
        self.assertFalse(detail['preview']['stamped'])
        self.call(sun,f'drawings/{drawing_id}/stamped.pdf',expected=409)
        self.assertFalse(any('stamped_pdf' in item for item in self.call(sun, 'state')['drawings']))

        # 无预览格式仍可登记盖章凭据，但不嵌入 PDF
        other = self.call(zhang, 'drawings', dict(project_id=1, code='QA-D3', title='无预览图纸',
                                                 description='', checker_id=2, reviewer_id=6,
                                                 approver_id=None, stamper_id=3))['id']
        self.upload_for_review(zhang, f'drawings/{other}', ('QA-D3.step', '首版', b'ISO-10303-21;'))
        self.assertEqual(self.call(zhang, f'drawings/{other}')['preview_state']['state'], 'failed')
        self.approve(self.as_user(2), other, 'checking',expected=409)
        self.approve(self.as_user(6), other, 'reviewing',expected=409)
        self.assertEqual(self.call(zhang,f'drawings/{other}')['drawing']['status'],'checking')
        self.call(sun, f'drawings/{other}/stamp',dict(reference='SEAL-2', version=1),expected=403)
        # 已盖章的图纸不能重复盖章
        self.call(self.as_user(3), f'drawings/{other}/stamp',
                  dict(reference='SEAL-3', note='', version=1, page=0, x=0.5, y=0.5, size=0.12), expected=404)
        # 印章位置越界由工作流层拒绝
        with wf.database(self.path) as db:
            with self.assertRaises(wf.Problem):
                wf.record_stamp(db, wf.one(db, 'members', 3), other,
                                dict(reference='SEAL-4', note='', version=0),
                                b'%PDF', dict(page=0, x=1.4, y=0.5, size=0.12))

    def test_demo_passwords_join_page_and_new_members(self):
        session = self.call(self.owner, 'session')
        self.assertEqual(session['demoPassword'], wf.DEMO_PASSWORD)
        self.assertGreaterEqual(len(session['demoUsers']), 10)
        self.assertIn('孙七', {person['name'] for person in session['demoUsers']})
        stamper = Client(self.url)
        self.call(stamper, 'login', {'username': 'sunqi', 'password': wf.DEMO_PASSWORD})
        self.assertEqual(self.call(stamper, 'state')['user']['team'], '文控')
        status, page = stamper.request('/join')
        self.assertEqual(status, 200)
        self.assertIn('同事入口', page.decode('utf-8'))
        status, script = stamper.request('/join.js')
        self.assertEqual(status, 200)
        self.assertIn('demo-login', script.decode('utf-8'))
        self.call(stamper, 'demo-login', {'userId': 11}, expected=404)

    def test_private_authentication_and_origin(self):
        db_path = self.root / 'private.sqlite3'
        wf.initialize(db_path, False)
        credentials = dict(username='local-admin', password='test-password-only')
        with wf.database(db_path, True) as db:
            wf.create_member(db, {**credentials, 'name': '本地管理员', 'team': '管理', 'role': 'admin'})
        user = Client(self.serve(db_path, False))
        self.assertIsNone(self.call(user, 'session')['user'])
        self.call(user, 'state', expected=401)
        self.call(user, 'demo-login', {'userId': 1}, expected=403)
        self.call(user,'login',{'username':'本地管理员'})
        self.call(user, 'login', credentials)
        self.assertEqual(self.call(user, 'state')['user']['name'], '本地管理员')
        self.call(user, 'projects', self.project(), expected=403, origin='http://example.invalid')
        self.call(user, 'members', dict(username='crew', password='test-member-password', name='电气成员', team='电气', role='member'))
        self.call(user, 'logout', {})
        self.call(user, 'state', expected=401)
        self.call(user, 'login', {'username': 'crew', 'password': 'test-member-password'})
        self.call(user, 'projects', self.project(), expected=403)
        with self.assertRaises(wf.Problem):
            wf.initialize(db_path, True)


if __name__ == '__main__':
    unittest.main()
