from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import workflow as wf
import wbs
import project_files as pf
from test_workflow import prepared_designer, saved_card


class WbsTests(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'test.sqlite3';wf.initialize(self.path,True)
        self.row=dict(name='预制舱验收',code='TEST',product='同规格 A',wbs='T-100.01.021-030',dates={'interface':'2027-02-01'})

    def load(self,row=None,trade='机械设计',commit=True,uid=1):
        with wf.database(self.path,True) as db:
            return wbs.import_rows(db,wf.one(db,'members',uid),{'rows':[self.row if row is None else row],'trade':trade},commit)

    def snapshot(self,uid=1):
        with wf.database(self.path) as db:
            return wf.state(db,wf.one(db,'members',uid))

    def view(self,uid=1):
        return next(p for p in self.snapshot(uid)['projects'] if p['code']=='TEST')

    def edit(self,act,ids,uid=1,**fields):
        p=self.view();data=dict(action=act,ids=ids,project=p['id'],revision=p['wbs']['revision']);data.update(fields)
        with wf.database(self.path,True) as db:
            return wbs.mutate(db,wf.one(db,'members',uid),data)

    def test_incremental_concurrent_preview_and_restart(self):
        before=self.snapshot();self.assertEqual(self.load(commit=False)['count'],10)
        self.assertEqual(self.snapshot()['revision'],before['revision'])
        with ThreadPoolExecutor(max_workers=2) as pool: results=list(pool.map(lambda _:self.load(),range(2)))
        self.assertEqual(sorted(r['count'] for r in results),[0,10]);self.assertEqual(self.load()['rows'][0]['duplicate'],10)
        result=self.load({**self.row,'wbs':'T-100.01.021-032'});self.assertEqual(len(result['added']),2)
        self.assertEqual([r['code'] for r in self.view()['wbs']['rows'] if r['id'] in [x['id'] for x in result['added']]],['T-100.01.031','T-100.01.032'])
        diff=self.load({**self.row,'dates':{'interface':'2027-03-01'},'designer':'另一人'})
        self.assertEqual(len(diff['rows'][0]['changes']),10);self.assertEqual(diff['updated_count'],10);self.assertEqual(self.load(trade='电气设计')['rows'][0]['new_trade'],10)
        wf.initialize(self.path,True);p=self.view();self.assertEqual(len(p['wbs']['rows']),22)
        self.assertTrue(all(plan['interface']['due_at']=='2027-02-01' for plan in p['wbs']['plans'].values()))
        self.assertEqual(next(p for p in self.snapshot()['projects'] if p['id']==1),next(p for p in before['projects'] if p['id']==1))

    def test_shared_wbs_and_trade_suggestions_work_in_either_import_order(self):
        for run,(first,second) in enumerate(((wbs.TRADES[0],wbs.TRADES[1]),(wbs.TRADES[1],wbs.TRADES[0])),1):
            name=f'跨专业导入验收 {run}'
            first_row={**self.row,'name':name,'code':f'FIRST-{run}','wbs':f'T-20{run}.01.021-022','designer':f'{first}计划人员'}
            second_row={**first_row,'code':f'SECOND-{run}','designer':f'{second}计划人员'}
            self.load(first_row,trade=first)
            preview=self.load(second_row,trade=second,commit=False)
            self.assertFalse(preview['rows'][0]['issue'])
            self.assertEqual(preview['rows'][0]['project_code'],first_row['code'])
            self.assertEqual((preview['rows'][0]['new_items'],preview['rows'][0]['new_trade'],preview['rows'][0]['duplicate']),(0,2,0))
            committed=self.load(second_row,trade=second)
            self.assertEqual(len(committed['added']),2)

            projects=[p for p in self.snapshot()['projects'] if p['name']==name]
            self.assertEqual(len(projects),1)
            rows=projects[0]['wbs']['rows']
            self.assertEqual(len({r['item_id'] for r in rows}),2)
            self.assertEqual(len(rows),4)
            self.assertEqual({r['trade'] for r in rows},set(wbs.TRADES))
            self.assertEqual({r['trade']:r['suggested'] for r in rows if r['code'].endswith('.021')},
                             {first:f'{first}计划人员',second:f'{second}计划人员'})

    def test_electric_first_direct_mechanical_assignment_and_plan_supplement(self):
        original={**self.row,'wbs':'T-100.01.021-022','designer':'电气计划人员'}
        self.load(original,trade=wbs.TRADES[1])
        electric=self.view()['wbs']['rows'];items=[r['item_id'] for r in electric]
        revision=self.view()['wbs']['revision']
        with self.assertRaises(wf.Problem):
            self.edit('assign',[],trade=wbs.TRADES[0],items=items,owner=4,due_at='2027-03-01')
        self.assertEqual(len(self.view()['wbs']['rows']),2)
        self.edit('assign',[],trade=wbs.TRADES[0],items=items[:1],owner=5,due_at='2027-03-01')
        with self.assertRaises(wf.Problem):
            self.edit('assign',[],revision=revision,trade=wbs.TRADES[0],items=items,owner=5,due_at='2027-03-01')
        mechanics=[r for r in self.view()['wbs']['rows'] if r['trade']==wbs.TRADES[0]]
        wid=mechanics[0]['id'];self.assertEqual(mechanics[0]['owner_id'],5)
        self.edit('date',[wid],node='bom',start_at='2027-01-01',due_at='2027-02-05')
        row={**original,'code':'DIFFERENT','name':'机械表项目简称','designer':'机械计划人员','dates':{'bom':'2027-02-06','interface':'2027-02-03'}}
        preview=self.load(row,commit=False)
        self.assertEqual((preview['count'],preview['updated_count']),(1,1))
        self.assertEqual(self.view()['wbs']['rows'][0]['suggested'], '电气计划人员' if self.view()['wbs']['rows'][0]['trade']==wbs.TRADES[1] else '')
        result=self.load(row);self.assertEqual((result['count'],result['updated_count']),(1,1))
        p=self.view();rows=p['wbs']['rows'];mechanics=[r for r in rows if r['trade']==wbs.TRADES[0]]
        self.assertEqual({r['suggested'] for r in mechanics},{'机械计划人员'})
        self.assertEqual(mechanics[0]['owner_id'],5)
        self.assertEqual(p['wbs']['plans'][mechanics[0]['plan_id']]['bom']['due_at'],'2027-02-05')
        self.assertEqual(p['wbs']['plans'][mechanics[0]['plan_id']]['interface']['due_at'],'2027-02-03')
        self.assertEqual([r for r in rows if r['trade']==wbs.TRADES[1]],electric)
        duplicate=self.load(row);self.assertEqual((duplicate['count'],duplicate['updated_count']),(0,0))

    def test_conflicting_name_and_number_requires_review(self):
        self.load()
        self.load({**self.row,'name':'其他项目','code':'OTHER','wbs':'T-200.001'})
        self.assertTrue(self.load({**self.row,'code':'OTHER'},trade=wbs.TRADES[1],commit=False)['rows'][0]['issue'])
        self.assertTrue(self.load({**self.row,'name':'其他项目'},trade=wbs.TRADES[1],commit=False)['rows'][0]['issue'])
        self.assertTrue(self.load({**self.row,'code':'UNKNOWN','wbs':'T-100.01.031'},trade=wbs.TRADES[1],commit=False)['rows'][0]['issue'])
        self.assertEqual(wbs.expand('T-100.\r01.001/005/009'),['T-100.01.001','T-100.01.005','T-100.01.009'])

    def test_schedule_and_flow_tools_on_shared_items_before_dispatch(self):
        self.load({**self.row,'wbs':'T-100.01.021-023'},trade=wbs.TRADES[1])
        electric=self.view()['wbs']['rows']
        items=[r['item_id'] for r in electric]
        mechanical={'trade':wbs.TRADES[0]}
        with self.assertRaises(wf.Problem):
            self.edit('date',[],uid=2,items=items[:1],node='cost',start_at='2027-01-01',due_at='2027-01-03',**mechanical)
        with self.assertRaises(wf.Problem):
            self.edit('share',[],items=items[:1],**mechanical)
        self.assertEqual(self.view()['wbs']['rows'],electric)

        self.edit('date',[],items=items[:1],node='cost',start_at='2027-01-01',due_at='2027-01-03',**mechanical)
        first=next(r for r in self.view()['wbs']['rows'] if r['trade']==wbs.TRADES[0])
        self.edit('share',[first['id']],items=items[1:2],**mechanical)
        rows=[r for r in self.view()['wbs']['rows'] if r['trade']==wbs.TRADES[0]]
        self.assertEqual(len({r['plan_id'] for r in rows}),1)
        self.assertEqual(len({r['flow_id'] for r in rows}),2)
        self.edit('merge',[r['id'] for r in rows],items=items[2:],same_spec=True,**mechanical)
        rows=[r for r in self.view()['wbs']['rows'] if r['trade']==wbs.TRADES[0]]
        self.assertEqual(len({r['flow_id'] for r in rows}),1)
        self.assertTrue(all(r['owner_id'] is None for r in rows))
        self.edit('split',[rows[-1]['id']],**mechanical)
        project=self.view()
        rows=[r for r in project['wbs']['rows'] if r['trade']==wbs.TRADES[0]]
        self.assertEqual(len({r['flow_id'] for r in rows}),2)
        self.assertTrue(all(project['wbs']['plans'][r['plan_id']]['cost']['due_at']=='2027-01-03' for r in rows))
        self.assertEqual([r for r in project['wbs']['rows'] if r['trade']==wbs.TRADES[1]],electric)

    def test_file_tools_use_the_selected_discipline_on_shared_items(self):
        self.load({**self.row,'wbs':'T-100.01.021-022'},trade=wbs.TRADES[1])
        project=self.view();pid=project['id'];electric=project['wbs']['rows']
        items=[r['item_id'] for r in electric]
        mechanical={'trade':wbs.TRADES[0]}
        with wf.database(self.path,True) as db:
            file_id=saved_card(db,pid,5,'cost','验收.txt',b'test')
            drawing_file=saved_card(db,pid,5,'interface','GA.pdf',b'first')
        with self.assertRaises(wf.Problem):
            self.edit('files',[],uid=5,items=items[:1],file=file_id,**mechanical)
        with self.assertRaises(wf.Problem):
            self.edit('release',[],items=items[1:],file=drawing_file,version=1,**mechanical)
        self.assertEqual(self.view()['wbs']['rows'],electric)
        self.edit('files',[],items=items[:1],file=file_id,**mechanical)
        with wf.database(self.path,True) as db:
            drawing=db.execute('SELECT id,version FROM drawings WHERE version>0 LIMIT 1').fetchone()
            db.execute("UPDATE drawings SET project_id=?,set_id=NULL,status='stamped',stamp_provider='controlled',stamped_pdf=? WHERE id=?",(pid,b'%PDF-test-stamp',drawing['id']))
            db.execute("INSERT INTO project_file_reviews(file_id,version,drawing_id,drawing_version,status,reviewer_id,submitted_at) VALUES (?,1,?,?,'completed',2,?)",(drawing_file,*drawing,wf.now()))
        self.edit('release',[],items=items[1:],file=drawing_file,version=1,**mechanical)
        rows=self.view()['wbs']['rows']
        self.assertEqual([r for r in rows if r['trade']==wbs.TRADES[1]],electric)
        first,second=[r for r in rows if r['trade']==wbs.TRADES[0]]
        self.assertEqual(first['files'],[file_id])
        self.assertEqual([r['id'] for r in second['releases']],[drawing_file])

    def test_confirming_project_match_does_not_move_wbs_between_projects(self):
        self.load()
        other={**self.row,'name':'另一个项目','code':'OTHER','wbs':'T-100.01.021','confirmed':True}
        result=self.load(other,trade='电气设计',commit=False)
        self.assertIn('WBS 已出现在其他项目',result['rows'][0]['issue'])
        self.assertEqual(result['count'],0)

    def test_ambiguous_and_closed(self):
        for r in ({'wbs':''},{'code':''},{'wbs':'A.030-020'},{'code':'PRJ-2026-004','name':'工装夹具标准化'},{'name':'智能装配线改造'},{'dates':{'bom':'未经确认'}}):
            res=self.load({**self.row,**r});self.assertTrue(res['rows'][0]['issue']);self.assertFalse(res['added'])
        self.assertEqual(wbs.expand('T-1.001、002'),['T-1.001','T-1.002']);self.assertEqual(len(wbs.expand('T-1.001-20')),20)
        with self.assertRaises(wf.Problem):self.load(uid=5)

    def test_dates_sharing_merge_files_and_release(self):
        self.load();p=self.view();ids=[r['id'] for r in p['wbs']['rows']];base=p['wbs']['revision']
        self.edit('assign',ids,owner=5,due_at='2027-03-01')
        with self.assertRaises(wf.Problem):self.edit('date',ids,revision=base,node='brief',start_at='2027-01-01',due_at='2027-01-03')
        self.edit('share',ids[:3]);self.edit('date',ids[:1],node='preparation_total',start_at='2027-01-01',due_at='2027-01-15')
        p=self.view();rs=p['wbs']['rows'];plans=p['wbs']['plans'];self.assertEqual(len({r['flow_id'] for r in rs}),10)
        self.assertEqual(plans[rs[2]['plan_id']]['brief']['due_at'],'2027-01-06');self.assertNotIn('brief',plans[rs[3]['plan_id']]);self.assertEqual(plans[rs[2]['plan_id']]['interface']['due_at'],'2027-01-15')
        self.edit('merge',ids[:2],same_spec=True);self.edit('date',ids[:1],node='production_total',start_at='2027-02-01',due_at='2027-02-12')
        with self.assertRaises(wf.Problem):self.edit('product',ids[:1],product='规格 B')
        self.edit('product',ids[:2],product='规格 B');self.assertEqual(self.view()['wbs']['rows'][1]['product'],'规格 B')
        with wf.database(self.path,True) as db:fid=saved_card(db,p['id'],5,'cost','验收.txt',b'test')
        self.edit('files',ids[:2],uid=5,file=fid);self.edit('files',ids[4:5],uid=5,file=fid)
        p=self.view(5);rs=p['wbs']['rows'];self.assertEqual(rs[0]['files'],[fid]);self.assertEqual(rs[0]['flow_id'],rs[1]['flow_id']);self.assertEqual(rs[0]['parts']['cost'],6);self.assertEqual(rs[2]['parts']['cost'],0)
        self.assertEqual(p['wbs']['plans'][rs[0]['plan_id']]['bom']['due_at'],'2027-02-10');self.assertEqual(rs[4]['parts']['cost'],6)
        self.assertFalse(p['production_ready']['5']);self.assertFalse(any(p['code']=='TEST' for p in self.snapshot(4)['projects']))
        with self.assertRaises(wf.Problem):self.edit('date',ids[:1],uid=5,node='cost',start_at='',due_at='')
        self.edit('split',ids[:1]);p=self.view();self.assertNotEqual(p['wbs']['rows'][0]['flow_id'],p['wbs']['rows'][1]['flow_id'])

    def test_identical_unassigned_work_can_merge_before_dispatch(self):
        self.load();rows=self.view()['wbs']['rows'];ids=[r['id'] for r in rows[:3]]
        self.assertTrue(all(r['owner_id'] is None for r in rows))
        self.edit('merge',ids,same_spec=True)
        merged=self.view()['wbs']['rows'][:3]
        self.assertEqual(len({r['flow_id'] for r in merged}),1)
        self.assertEqual(len({r['plan_id'] for r in merged}),1)
        self.edit('assign',ids,owner=5,due_at='2027-03-01')
        self.assertEqual({r['owner_id'] for r in self.view()['wbs']['rows'][:3]},{5})

    def test_unassigned_merge_rejects_conflicting_suggested_designers(self):
        self.load();rows=self.view()['wbs']['rows'];ids=[r['id'] for r in rows[:2]]
        with wf.database(self.path,True) as db:
            db.execute('UPDATE wbs_work SET suggested=? WHERE id=?',('设计甲',ids[0]))
            db.execute('UPDATE wbs_work SET suggested=? WHERE id=?',('设计乙',ids[1]))
        with self.assertRaisesRegex(wf.Problem,'表内建议设计人不同'):
            self.edit('merge',ids,same_spec=True)

    def test_electric_default_and_explicit_exceptions(self):
        self.load();self.edit('assign',[],trade='电气设计',default=True,owner=4,due_at='2027-01-25')
        rows=self.view()['wbs']['rows'];electric=[r for r in rows if r['trade']=='电气设计'];self.assertEqual(len(electric),10);self.assertEqual({r['owner_id'] for r in electric},{4})
        self.edit('assign',[electric[0]['id']],owner=6,due_at='2027-01-25');self.load({**self.row,'wbs':'T-100.01.021-032'})
        p=self.view();electric=[r for r in p['wbs']['rows'] if r['trade']=='电气设计'];self.assertEqual([r['owner_id'] for r in electric],[6]+[4]*11)
        self.assertEqual(len(self.view(6)['wbs']['rows']),1)
        with self.assertRaises(wf.Problem):self.edit('merge',[electric[0]['id'],electric[1]['id']],same_spec=True)
        with wf.database(self.path) as db:self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(),[])

    def test_cross_team_dispatch_activates_only_after_approval(self):
        with wf.database(self.path,True) as db:
            db.execute("UPDATE members SET role='admin',manager_id=1 WHERE id=3")
        self.load(uid=3);p=self.view();ids=[r['id'] for r in p['wbs']['rows']];self.edit('assign',[],uid=3,trade='电气设计',default=True,owner=4,due_at='2027-01-25')
        r=next(r for r in self.view()['wbs']['rows'] if r['trade']=='电气设计');self.assertEqual(r['request_status'],'pending');self.assertIsNone(r['owner_id'])
        self.load({**self.row,'wbs':'T-100.01.031'},trade='电气设计',uid=3)
        self.assertFalse(any(p['code']=='TEST' for p in self.snapshot(4)['projects']))
        with wf.database(self.path,True) as db:wf.decide_dispatch(db,wf.one(db,'members',2),r['request_id'],{'decision':'approve'})
        self.assertEqual(self.view()['wbs']['default_owner'],4);self.assertEqual(len(self.view(4)['wbs']['rows']),len(ids)+1)

    def test_split_phase_assignment_without_dispatch_dates(self):
        self.load({**self.row,'wbs':'T-100.01.021-022'})
        p=self.view();pid=p['id'];first,second=[r['id'] for r in p['wbs']['rows']]
        with wf.database(self.path,True) as db:
            db.execute("UPDATE members SET discipline='机械设计' WHERE id=7")
        self.edit('assign',[first],owner=5)
        self.assertEqual(wbs.owner_pair(self.view()['wbs']['rows'][0]),(5,5))
        self.edit('assign',[first,second],phase='production',owner=7)
        wf.initialize(self.path,True)
        rows=self.view()['wbs']['rows']
        self.assertEqual([wbs.owner_pair(r) for r in rows],[(5,7),(None,7)])
        self.assertEqual(len(self.view(5)['wbs']['rows']),1)
        self.assertEqual(len(self.view(7)['wbs']['rows']),2)
        self.assertFalse(self.view(7)['production_ready']['7'])
        with wf.database(self.path,True) as db:
            self.assertEqual({tuple(r) for r in db.execute('SELECT assignee_id,due_at FROM tasks WHERE project_id=?',(pid,))},{(5,''),(7,'')})
            with self.assertRaises(wf.Problem):
                pf.check_production(db,pid,7,'drawings')
            with self.assertRaises(wf.Problem):
                wf.create_tasks(db,wf.one(db,'members',1),dict(project_id=pid,assignee_ids=[5],title='普通任务'))
            prepared_designer(db,pid,5)
            prep={node:fid for node,fid in db.execute('SELECT category,id FROM project_files WHERE project_id=?',(pid,))}
            bom=saved_card(db,pid,7,'bom','BOM.txt',b'bom')
        with self.assertRaises(wf.Problem):
            self.edit('files',[first],uid=7,file=prep['cost'])
        with self.assertRaises(wf.Problem):
            self.edit('files',[first],uid=7,file=bom)
        for node in ('dfmea','cost','longlead','interface'):
            self.edit('files',[first],uid=5,file=prep[node])
        self.assertTrue(self.view(7)['production_ready']['7'])
        with wf.database(self.path) as db:
            pf.check_production(db,pid,7,'drawings')
        self.edit('files',[first],uid=7,file=bom)
        with self.assertRaises(wf.Problem):
            self.edit('files',[second],uid=7,file=bom)
        with self.assertRaises(wf.Problem):
            self.edit('merge',[first,second],same_spec=True)

    def test_task_deadline_follows_latest_node_for_assigned_phase(self):
        self.load({**self.row, 'wbs': 'T-100.01.021-022', 'dates': {}})
        self.load({**self.row, 'wbs': 'T-100.01.021', 'dates': {}}, trade='电气设计')
        project = self.view()
        pid = project['id']
        mechanical = [row['id'] for row in project['wbs']['rows'] if row['trade'] == '机械设计']
        electric = next(row['id'] for row in project['wbs']['rows'] if row['trade'] == '电气设计')
        self.edit('assign', mechanical, owner=5)
        self.edit('assign', [electric], owner=4)
        with wf.database(self.path, True) as db:
            db.execute("UPDATE members SET discipline='机械设计' WHERE id=7")
            ordinary, = wf.create_tasks(db, wf.one(db, 'members', 1), {
                'project_id': pid, 'title': '普通任务', 'assignee_ids': [5], 'due_at': '2027-08-01',
            })['ids']
        self.edit('assign', mechanical, owner=7, phase='production')

        def deadlines(uid):
            return {task['assignee_id']: task['wbs_due_at'] for task in self.snapshot(uid)['tasks']
                    if task['project_id'] == pid and 'wbs_due_at' in task}

        self.assertEqual(deadlines(1), {4: '', 5: '', 7: ''})
        self.edit('date', [mechanical[0]], node='preparation_total', start_at='2027-01-01', due_at='2027-01-21')
        self.edit('date', [mechanical[1]], node='brief', start_at='', due_at='2027-02-08')
        self.edit('date', mechanical, node='production_total', start_at='2027-02-01', due_at='2027-02-28')
        self.edit('date', [electric], node='output', start_at='', due_at='2027-04-01')
        self.assertEqual(deadlines(1), {4: '2027-04-01', 5: '2027-02-08', 7: '2027-02-28'})
        self.assertEqual(deadlines(5), {5: '2027-02-08'})
        self.edit('date', [mechanical[1]], node='brief', start_at='', due_at='')
        self.assertEqual(deadlines(5), {5: '2027-01-21'})
        task = next(task for task in self.snapshot(5)['tasks'] if task['id'] == ordinary)
        self.assertEqual(task['due_at'], '2027-08-01')
        self.assertNotIn('wbs_due_at', task)

    def test_independent_phase_approval(self):
        with wf.database(self.path,True) as db:
            db.execute("UPDATE members SET role='admin',manager_id=1 WHERE id=3")
            db.execute("UPDATE members SET discipline='电气设计',manager_id=3 WHERE id=7")
        self.load({**self.row,'wbs':'T-100.01.021'},trade='电气设计',uid=3)
        wid=self.view()['wbs']['rows'][0]['id']
        self.edit('assign',[wid],phase='production',owner=4,uid=3)
        self.edit('assign',[wid],phase='preparation',owner=7,uid=3)
        row=self.view()['wbs']['rows'][0]
        self.assertEqual(wbs.owner_pair(row),(7,None))
        pending=row['phases']['production']
        self.assertEqual(pending['request_status'],'pending')
        self.assertFalse(any(p['code']=='TEST' for p in self.snapshot(4)['projects']))
        with wf.database(self.path,True) as db:
            self.assertEqual(wf.one(db,'dispatch_requests',pending['request_id'])['due_at'],'')
            wf.decide_dispatch(db,wf.one(db,'members',2),pending['request_id'],{'decision':'approve'})
        self.assertEqual(wbs.owner_pair(self.view(4)['wbs']['rows'][0]),(7,4))

    def test_controlled_reference_keeps_released_version_on_new_draft(self):
        self.load();p=self.view();pid=p['id'];ids=[r['id'] for r in p['wbs']['rows']][:2]
        self.edit('assign',ids,owner=5,due_at='2027-02-01')
        with wf.database(self.path,True) as db:
            fid=saved_card(db,pid,5,'interface','GA.pdf',b'first')
        with self.assertRaises(wf.Problem):self.edit('release',ids,file=fid,version=1)
        with wf.database(self.path,True) as db:
            drawing=db.execute('SELECT id,version FROM drawings WHERE version>0 LIMIT 1').fetchone()
            db.execute("UPDATE drawings SET project_id=?,set_id=NULL,status='stamped',stamp_provider='controlled',stamped_pdf=? WHERE id=?",(pid,b'%PDF-test-stamp',drawing['id']))
            db.execute("INSERT INTO project_file_reviews(file_id,version,drawing_id,drawing_version,status,reviewer_id,submitted_at) VALUES (?,1,?,?,'completed',2,?)",(fid,*drawing,wf.now()))
        self.edit('release',ids,file=fid,version=1)
        with wf.database(self.path,True) as db:
            db.execute('UPDATE project_files SET version=2 WHERE id=?',(fid,))
            db.execute('INSERT INTO project_file_versions VALUES (?,2,?,?,?,?,?)',(fid,'GA.pdf',5,b'draft',5,wf.now()))
        p=self.view();affected=[r for r in p['wbs']['rows'] if r['id'] in ids]
        self.assertEqual([r['releases'][0]['version'] for r in affected],[1,1]);self.assertNotEqual(affected[0]['plan_id'],affected[1]['plan_id'])
        self.assertEqual([r['parts']['interface'] for r in affected],[16,16]);self.assertEqual(p['wbs']['controlled'][0]['version'],1)
        with self.assertRaises(wf.Problem):self.edit('release',ids,file=fid,version=2)
        self.edit('release',ids[1:],file=fid,version=1,remove=True)
        self.assertFalse(self.view()['wbs']['rows'][1]['releases'])

    def test_commit_rechecks_preview_atomically(self):
        with self.assertRaises(wf.Problem):
            with wf.database(self.path,True) as db:
                wbs.import_rows(db,wf.one(db,'members',1),{'trade':'机械设计','require_clean':True,'rows':[self.row,{**self.row,'wbs':''}]},True)
        self.assertFalse(any(p['code']=='TEST' for p in self.snapshot()['projects']))

    def test_step_dates_count_working_days_and_stay_inside_the_phase(self):
        from datetime import date, timedelta
        # 2027-01-01 is a Friday, 2027-01-02 a Saturday, 2027-02-28 a Sunday.
        self.assertEqual(pf.add_workdays('2027-01-01',3),'2027-01-06')
        self.assertEqual(pf.add_workdays('2027-01-02',1),'2027-01-04')
        self.assertEqual(pf.add_workdays('2027-02-28',-2),'2027-02-25')
        self.assertEqual(pf.add_workdays('2027-01-02',0),'2027-01-02')
        self.assertEqual(wbs.offset('2027-01-01',7),'2027-01-12')
        self.assertEqual(pf.step_due('',3),'')
        with self.assertRaises(wf.Problem):pf.step_due('9999-12-30',5)
        # A phase shorter than an offset: the step is due on the phase end, not after it.
        short=pf.phase_step_dates(pf.PREPARATION_TOTAL,'2027-01-04','2027-01-06')
        self.assertEqual({k:v[1] for k,v in short.items()},dict(brief='2027-01-06',dfmea='2027-01-06',cost='2027-01-06',longlead='2027-01-06',interface='2027-01-06'))
        # A phase end a person put on a Sunday is kept for the steps due on it; the BOM moves back two working days.
        weekend=pf.phase_step_dates(pf.PRODUCTION_TOTAL,'2027-02-01','2027-02-28')
        self.assertEqual({k:v[1] for k,v in weekend.items()},dict(purchase='2027-02-08',drawings='2027-02-28',bom='2027-02-25',output='2027-02-28'))
        first=date(2027,1,1)
        for begin in range(14):
            for length in range(21):
                start,end=(first+timedelta(days=begin)).isoformat(),(first+timedelta(days=begin+length)).isoformat()
                for total in (pf.PREPARATION_TOTAL,pf.PRODUCTION_TOTAL):
                    for step,(step_start,due) in pf.phase_step_dates(total,start,end).items():
                        self.assertEqual(step_start,start)
                        self.assertTrue(start<=due<=end,(total,step,start,end,due))
                        self.assertTrue(date.fromisoformat(due).weekday()<5 or due in (start,end),(total,step,start,end,due))
        # The WBS plan and the designer schedule derive the same dates from the same phase.
        self.load({**self.row,'wbs':'T-100.01.021','dates':{}});wid=self.view()['wbs']['rows'][0]['id']
        self.edit('date',[wid],node='preparation_total',start_at='2027-01-01',due_at='2027-01-15')
        self.edit('date',[wid],node='production_total',start_at='2027-01-18',due_at='2027-02-13')
        plan=next(iter(self.view()['wbs']['plans'].values()))
        self.assertEqual({k:plan[k]['due_at'] for k in pf.CATEGORIES},dict(brief='2027-01-06',dfmea='2027-01-08',cost='2027-01-12',longlead='2027-01-08',interface='2027-01-15',
            purchase='2027-01-25',drawings='2027-02-13',bom='2027-02-11',output='2027-02-13'))
        with wf.database(self.path,True) as db:
            owner=wf.one(db,'members',1);revision=0
            for field,value in (('start_at','2027-01-01'),('due_at','2027-01-15')):
                saved=pf.save_step_date(db,owner,1,5,pf.PREPARATION_TOTAL,{'field':field,'value':value,'revision':revision});revision=saved['revision']
            self.assertEqual({k:v['due_at'] for k,v in saved['steps'].items()},{k:plan[k]['due_at'] for k in pf.PREPARATION})
            revision=0
            for field,value in (('start_at','2027-01-18'),('due_at','2027-02-13')):
                saved=pf.save_step_date(db,owner,1,5,pf.PRODUCTION_TOTAL,{'field':field,'value':value,'revision':revision});revision=saved['revision']
            self.assertEqual({k:v['due_at'] for k,v in saved['steps'].items()},{k:plan[k]['due_at'] for k in pf.PRODUCTION})

    def test_range_only_where_a_code_cannot_be_meant(self):
        self.assertEqual(wbs.expand('T-100.01.021-023'),['T-100.01.021','T-100.01.022','T-100.01.023'])
        self.assertEqual(wbs.expand('1.1-1.3'),['1.1','1.2','1.3'])
        self.assertEqual(wbs.expand('P-10-P-12'),['P-10','P-11','P-12'])
        self.assertEqual(wbs.expand('P-10~12'),['P-10','P-11','P-12'])
        self.assertEqual(wbs.expand('P-1至3'),['P-1','P-2','P-3'])
        self.assertEqual(wbs.expand('T-1.001、003-005'),['T-1.001','T-1.003','T-1.004','T-1.005'])
        # A hyphen after a hyphen-separated number is part of the code: nothing is multiplied and nothing is refused.
        self.assertEqual(wbs.expand_with_notes('P-2024-05'),(['P-2024-05'],[]))
        self.assertEqual(wbs.expand_with_notes('2024-05'),(['2024-05'],[]))
        self.assertEqual(wbs.expand_with_notes('P-12-P-10'),(['P-12-P-10'],[]))
        codes,notes=wbs.expand_with_notes('P-10-12')
        self.assertEqual(codes,['P-10-12'])
        self.assertEqual([(n['kind'],n['token'],n['range'],n['count']) for n in notes],[('wbs_literal','P-10-12','P-10~12',3)])
        self.assertIn('P-10~12',notes[0]['text'])
        self.assertEqual(wbs.expand_with_notes('24-105')[0],['24-105'])
        self.assertEqual(wbs.expand_with_notes('24-105')[1][0]['count'],82)
        # Where the hyphen can only be a range sign, a descending or oversized range is still refused.
        for raw in ('A.030-020','T-1.001-900','P-12~10','T-1.001、005-003'):
            with self.assertRaisesRegex(wf.Problem,'区间不明确'):wbs.expand(raw)
        row={**self.row,'wbs':'P-10-12、P-2024-05','dates':{}}
        preview=self.load(row,commit=False)
        self.assertEqual((preview['count'],preview['note_count'],preview['rows'][0]['issue']),(2,1,''))
        self.assertEqual(preview['rows'][0]['notes'][0]['token'],'P-10-12')
        result=self.load(row)
        self.assertEqual((result['count'],result['note_count']),(2,1))
        self.assertEqual(sorted(r['code'] for r in self.view()['wbs']['rows']),['P-10-12','P-2024-05'])
        self.assertEqual(self.load({**row,'wbs':'T-100.01.021-022'})['rows'][0]['notes'],[])

    def test_import_reports_dates_only_the_owner_may_save(self):
        with wf.database(self.path,True) as db:
            db.execute("UPDATE members SET role='admin',manager_id=1 WHERE id=3")
        row={**self.row,'wbs':'T-100.01.021-022','dates':{'interface':'2027-02-01','bom':'2027-03-01'}}
        for commit in (False,True):
            result=self.load(row,commit=commit,uid=3)
            self.assertEqual((result['count'],result['dates_skipped'],result['dates_skipped_reason']),(2,4,'owner_only'))
            self.assertTrue(result['dates_skipped_message'])
            self.assertEqual(result['rows'][0]['dates_skipped'],4)
            self.assertEqual(sum(change[2]==wbs.DATES_OWNER_ONLY for change in result['rows'][0]['changes']),4)
        self.assertEqual(self.view()['wbs']['plans'],{plan:{} for plan in {r['plan_id'] for r in self.view()['wbs']['rows']}})
        # The same sheet again as an administrator: the rows exist, the dates are still not saved and still counted.
        again=self.load(row,uid=3)
        self.assertEqual((again['count'],again['dates_skipped'],again['rows'][0]['duplicate']),(0,4,2))
        # The super administrator saves them; nothing is skipped and nothing is left to report.
        saved=self.load(row)
        self.assertEqual((saved['dates_skipped'],saved['dates_skipped_reason'],saved['dates_skipped_message'],saved['updated_count']),(0,'','',2))
        self.assertTrue(all(plan['bom']['due_at']=='2027-03-01' for plan in self.view()['wbs']['plans'].values()))
        self.assertEqual(self.load(row,uid=3)['dates_skipped'],0)

    def test_team_lead_assigns_rows_of_own_team_only(self):
        # V2 raised TypeError here (a list united with a set), so no team lead could assign.
        self.load({**self.row,'name':'智能装配线改造','code':'PRJ-2026-001','wbs':'T-8.001-003','dates':{}})
        project=lambda uid:next(p for p in self.snapshot(uid)['projects'] if p['id']==1)
        ids=[r['id'] for r in project(1)['wbs']['rows']]
        def change(uid,selected,**fields):
            with wf.database(self.path,True) as db:
                return wbs.mutate(db,wf.one(db,'members',uid),dict(action='assign',ids=selected,project=1,revision=project(1)['wbs']['revision'],**fields))
        change(3,ids[:1],owner=5)
        owners=lambda:{r['id']:r['owner_id'] for r in project(1)['wbs']['rows']}
        self.assertEqual(owners()[ids[0]],5)
        change(1,ids[1:2],owner=7)
        # A row held by another team stays out of the lead's reach.
        with self.assertRaises(wf.Problem) as refused:change(3,ids[1:2],owner=5)
        self.assertEqual(refused.exception.status,403)
        self.assertEqual(owners()[ids[1]],7)

    def test_owner_and_lead_get_the_same_project_figures_counted_by_flow(self):
        from datetime import date, timedelta
        day=lambda n:(date.today()+timedelta(days=n)).isoformat()
        demo={**self.row,'name':'智能装配线改造','code':'PRJ-2026-001','wbs':'T-9.001-003','dates':{}}
        self.load(demo)
        project=lambda uid:next(p for p in self.snapshot(uid)['projects'] if p['id']==1)
        rows=project(1)['wbs']['rows'];ids=[r['id'] for r in rows]
        def change(action,selected,**fields):
            revision=project(1)['wbs']['revision']
            with wf.database(self.path,True) as db:
                wbs.mutate(db,wf.one(db,'members',1),dict(action=action,ids=selected,project=1,revision=revision,**fields))
        change('merge',ids[:2],same_spec=True)
        change('assign',ids[:2],owner=5)
        change('date',ids[:1],node='preparation_total',start_at=day(-30),due_at=day(-10))
        change('date',ids[:1],node='output',start_at='',due_at=day(3))
        owner,lead,mech_lead,designer,outsider=(project(uid) for uid in (1,2,3,5,4))
        whole=owner['wbs_summary']['project']
        # Three WBS rows, two of them merged: two flows, nine steps each. The merged flow counts once.
        self.assertEqual((whole['flows'],whole['rows'],whole['steps'],whole['open'],whole['unassigned']),(2,3,18,18,9))
        self.assertEqual(whole['phases']['preparation'],dict(open=10,late=5,soon=0,planned=0,missing=5))
        self.assertEqual(whole['phases']['production'],dict(open=8,late=0,soon=1,planned=0,missing=7))
        self.assertEqual(whole['flows'],len({r['flow_id'] for r in owner['wbs']['rows']}))
        self.assertEqual((owner['wbs_summary']['unit'],owner['wbs_summary']['scope']),('flow','project'))
        self.assertEqual(owner['wbs_summary']['visible'],whole)
        # 袁组长 leads the electrical team: only the unassigned row is sent, yet the project figures are the owner's.
        self.assertEqual([r['code'] for r in lead['wbs']['rows']],['T-9.003'])
        self.assertEqual(lead['wbs_summary']['project'],whole)
        seen=lead['wbs_summary']['visible']
        self.assertEqual((lead['wbs_summary']['scope'],seen['flows'],seen['rows'],seen['open'],seen['unassigned']),('viewer',1,1,9,9))
        self.assertEqual(seen['phases']['preparation']['late'],0)
        self.assertEqual(mech_lead['wbs_summary'],owner['wbs_summary'])
        # A designer gets the figures of the rows sent to them and only the size of the whole project.
        self.assertEqual(designer['wbs_summary']['project'],dict(flows=2,rows=3,steps=18))
        self.assertEqual((designer['wbs_summary']['scope'],designer['wbs_summary']['visible']['flows'],designer['wbs_summary']['visible']['rows'],
                          designer['wbs_summary']['visible']['open'],designer['wbs_summary']['visible']['phases']['preparation']['late']),('viewer',1,2,9,5))
        self.assertEqual(len(designer['wbs']['rows']),2)
        self.assertEqual((outsider['wbs_summary']['scope'],outsider['wbs_summary']['visible']['rows']),('viewer',0))
        self.assertNotIn('wbs_summary',next(p for p in self.snapshot(1)['projects'] if p['id']==2))
        # Once every row belongs to another team the lead is sent no rows at all, and still learns that the
        # project is counted by flow and what the whole project stands at.
        change('assign',ids[2:],owner=5)
        owner,lead=project(1),project(2)
        self.assertNotIn('wbs',lead)
        self.assertEqual(lead['wbs_summary']['project'],owner['wbs_summary']['project'])
        self.assertEqual((owner['wbs_summary']['project']['open'],owner['wbs_summary']['project']['unassigned']),(18,0))
        self.assertEqual((lead['wbs_summary']['scope'],lead['wbs_summary']['visible']['flows'],lead['wbs_summary']['visible']['open']),('viewer',0,0))


if __name__=='__main__':unittest.main()
