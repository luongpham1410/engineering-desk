from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import workflow as wf
import wbs
import plan_sheet as ps


class SheetTests(unittest.TestCase):
    """Demo people: 1 王总 owner, 2 袁组长 electrical lead, 3 李组长 mechanical lead, 4 张三 (under 2), 5 李四 (under 3), 6 陈员工."""

    def setUp(self):
        tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'test.sqlite3';wf.initialize(self.path,True)
        with wf.database(self.path,True) as db:
            owner=wf.one(db,'members',1)
            wbs.import_rows(db,owner,{'rows':[dict(name='预制舱验收',code='TEST',product='同规格 A',wbs='T-9.001-003')],'trade':'电气设计'},True)
        self.pid=self.view()['id']
        self.works=[r['id'] for r in self.view()['wbs']['rows']]
        self.change('assign',self.works[:2],owner=4)
        self.change('assign',self.works[2:],owner=6)
        # 袁组长 holds a task in the project, which is how V2 lets a lead see the rows of the team.
        with wf.database(self.path,True) as db:
            wf.create_tasks(db,wf.one(db,'members',1),dict(project_id=self.pid,assignee_ids=[2],title='电气方案',description='说明',due_at='2099-01-01'))
        self.rows=[f'w{work}' for work in self.works]

    def wbs_rows(self,uid):
        return {key for key in self.read(uid)['rows'] if key.startswith('w')}

    def view(self,uid=1):
        with wf.database(self.path) as db:
            return next(p for p in wf.state(db,wf.one(db,'members',uid))['projects'] if p['code']=='TEST')

    def change(self,act,ids,uid=1,**fields):
        p=self.view();data=dict(action=act,ids=ids,project=p['id'],revision=p['wbs']['revision'],trade='电气设计');data.update(fields)
        with wf.database(self.path,True) as db:
            return wbs.mutate(db,wf.one(db,'members',uid),data)

    def read(self,uid=1,sub='',pid=None,**query):
        with wf.database(self.path) as db:
            return ps.read(db,wf.one(db,'members',uid),pid or self.pid,sub,{key:[value] for key,value in query.items()})

    def write(self,uid,method,sub,data,pid=None):
        with wf.database(self.path,True) as db:
            return ps.write(db,wf.one(db,'members',uid),pid or self.pid,method,sub,data)

    def put(self,row,field,value,uid=1,**more):
        return self.write(uid,'PATCH','',dict(row=row,field=field,value=value,**more))

    def refused(self,status,call,*args,**kwargs):
        with self.assertRaises(wf.Problem) as caught:
            call(*args,**kwargs)
        self.assertEqual(caught.exception.status,status,str(caught.exception))

    def info(self,uid=1):
        return self.read(uid)['project']

    def test_every_field_type_is_validated_and_read_back_typed(self):
        row,P=self.rows[0],ps.PROJECT_ROW
        good=dict(remarks='第一行\n第二行',hours=12.5,scheme_count=3,units='3 台 / 6 段',drawing_review='2027-02-01')
        info=dict(solution_engineer='外部方案师',project_manager='@2',contract_amount=1250000,gross_margin=-3.25,pie_packing=True,shipping_date='2027-03-01')
        for field,value in good.items():
            self.put(row,field,value)
        for field,value in info.items():
            self.put(P,field,value)
        self.assertEqual(self.read()['rows'][row]['values'],good)
        self.assertEqual(self.info()['values'],info)
        bad=dict(remarks=5,hours='12',scheme_count=1.5,units='x'*201,bom_first='2027-02-30',hvac_calc=20270301)
        for field,value in bad.items():
            self.refused(400,self.put,row,field,value)
        badinfo=dict(solution_engineer='@999',project_manager='@abc',contract_amount=-1,gross_margin=101,pie_packing='是',iom_date='27-03-01')
        for field,value in badinfo.items():
            self.refused(400,self.put,P,field,value)
        self.refused(400,self.put,row,'hours',1.234)
        self.refused(400,self.put,row,'hours',float('nan'))
        self.refused(404,self.put,row,'no_such_field','x')
        self.refused(404,self.put,'w999','remarks','x')
        self.refused(404,self.put,'x1','remarks','x')
        self.assertEqual(self.read()['rows'][row]['values'],good)
        # An empty value clears the cell; text is trimmed; a whole number is stored without a decimal point.
        self.put(row,'remarks','');self.put(P,'pie_packing',None);self.put(row,'hours',40.0);self.put(row,'units','  2 台  ')
        values=self.read()['rows'][row]['values']
        self.assertNotIn('remarks',values);self.assertNotIn('pie_packing',self.info()['values'])
        self.assertEqual((values['hours'],type(values['hours']),values['units']),(40,int,'2 台'))

    def test_every_field_has_its_four_facts(self):
        fields={f['key']:f for f in self.read()['fields']}
        self.assertEqual(set(fields),{k for k in ps.FIELDS if not k.startswith('note_')})
        for f in fields.values():
            self.assertIn(f['level'],('project','row'));self.assertIn(f['source'],('auto','manual'))
            self.assertIn(f['who'],(ps.PM,ps.LEAD,ps.DESIGNER,ps.PLANNER,ps.SYSTEM));self.assertTrue(f['when'])
            self.assertEqual(f['source']=='auto',f['who']==ps.SYSTEM)
        # The fields the department keeps once per project.
        self.assertEqual({k for k,f in fields.items() if f['level']=='project'},{'contract_amount','gross_margin','sales_manager','project_manager',
                         'solution_engineer','makers','production_start','iom_date','shipping_date','pie_packing','pie_owner'})
        self.assertEqual({k for k,f in fields.items() if f['source']=='auto'},{'on_schedule'})
        self.assertTrue(fields['on_schedule']['from'])
        # The money fields and their facts do not reach a lead or a designer.
        for uid in (2,4):
            self.assertNotIn('contract_amount',{f['key'] for f in self.read(uid)['fields']})

    def test_project_information_is_one_value_for_the_whole_project(self):
        P=ps.PROJECT_ROW
        self.put(P,'makers','某开关厂');self.put(P,'contract_amount',880000)
        # Every viewer reads the same project information; nobody but the managers of the project writes it.
        self.assertEqual(self.info(1)['values'],{'makers':'某开关厂','contract_amount':880000})
        self.assertEqual(self.info(4)['values'],{'makers':'某开关厂'})
        self.assertEqual((self.info(1)['edit'],self.info(2)['edit'],self.info(4)['edit']),('all','',''))
        self.assertIn('shipping_date',self.info(1)['can']);self.assertEqual(self.info(2)['can'],[])
        self.refused(403,self.put,P,'makers','组长改',uid=2)
        self.refused(403,self.put,P,'makers','设计人改',uid=4)
        # A project field is not written on a row, and a row field is not written as project information.
        self.refused(400,self.put,self.rows[0],'makers','写在行上')
        self.refused(400,self.put,P,'remarks','写在项目上')
        self.refused(400,self.write,1,'POST','/checks',dict(row=P,step='bom',label='x'))
        # The project information keeps its own history.
        self.put(P,'makers','另一开关厂')
        self.assertEqual([e['new'] for e in self.read(1,'/history',row=P,field='makers')['history']],['另一开关厂','某开关厂'])
        # A value written on a row before the field became project information still shows until the project's own is written.
        with wf.database(self.path,True) as db:
            db.execute("INSERT INTO plan_sheet_values VALUES (?,?,?,?,?,?)",(self.pid,self.rows[1],'iom_date','2027-05-01',1,'2026-01-01T00:00:00'))
            db.execute("INSERT INTO plan_sheet_values VALUES (?,?,?,?,?,?)",(self.pid,self.rows[1],'sales_manager','旧值',1,'2026-01-01T00:00:00'))
        self.assertEqual(self.info()['values']['iom_date'],'2027-05-01')
        self.assertNotIn('iom_date',self.read()['rows'][self.rows[1]]['values'])
        self.put(P,'iom_date','2027-06-01',was='2027-05-01')
        self.assertEqual(self.info()['values']['iom_date'],'2027-06-01')
        # An archived project's information is read only.
        with wf.database(self.path,True) as db:
            db.execute("UPDATE projects SET status='closed' WHERE id=?",(self.pid,))
        self.assertEqual(self.info()['edit'],'')
        self.refused(409,self.put,P,'makers','归档后')

    def test_an_automatic_field_is_never_typed(self):
        self.refused(403,self.put,self.rows[0],'on_schedule',True)
        self.refused(403,self.write,1,'POST','/batch',dict(cells=[dict(row=self.rows[0],field='on_schedule',value=False)]))
        self.assertNotIn('on_schedule',self.read()['rows'][self.rows[0]]['can'])

    def test_a_step_remark_belongs_to_one_step_of_one_row(self):
        row=self.rows[0]
        self.put(row,'note_interface','提图等甲方确认',uid=4)
        values=self.read()['rows'][row]['values']
        self.assertEqual(values['note_interface'],'提图等甲方确认')
        self.assertNotIn('remarks',values);self.assertNotIn('note_drawings',values)
        self.refused(400,self.put,row,'note_interface','x'*301,uid=4)
        self.refused(404,self.put,row,'note_nothing','x')
        self.assertEqual(len(self.read(4,'/history',row=row,field='note_interface')['history']),1)

    def test_who_may_edit_which_rows_and_fields(self):
        mine,other=self.rows[0],self.rows[2]
        # 张三 designs the first two items: the designer's fields of own rows, nothing else, and no other designer's row.
        for field in ('remarks','progress_today','issues','enclosure','equipment','client_materials','note_bom'):
            self.put(mine,field,'设计人填写',uid=4)
        self.put(mine,'scheme_count',2,uid=4)
        self.refused(403,self.put,mine,'hours',8,uid=4)
        self.refused(403,self.put,mine,'bom_first','2027-01-01',uid=4)
        self.refused(404,self.put,other,'remarks','不是我的行',uid=4)
        self.assertEqual(self.wbs_rows(4),set(self.rows[:2]))
        self.assertEqual(self.read(4)['rows'][mine]['edit'],'own')
        self.assertEqual(set(self.read(4)['rows'][mine]['can']),set(ps.OWN_FIELDS))
        # 袁组长 leads 张三: the designer's and the lead's fields of the team's rows, not the planner's;
        # 陈员工 is not in the team, so that row is not sent.
        self.put(mine,'hours',16,uid=2);self.put(mine,'drawing_review','2027-01-10',uid=2);self.put(mine,'units','2 台',uid=2)
        self.refused(403,self.put,mine,'material_purchase','2027-01-01',uid=2)
        self.assertEqual(self.read(2)['rows'][mine]['edit'],'all')
        self.assertNotIn('bom_first',self.read(2)['rows'][mine]['can'])
        self.assertNotIn(other,self.read(2)['rows'])
        self.refused(404,self.put,other,'hours',1,uid=2)
        # 李组长 leads the mechanical team and has no part in this project.
        self.refused(404,self.read,3)
        self.refused(404,self.put,mine,'remarks','x',uid=3)
        # The owner edits everything; an administrator who created the project too.
        self.put(other,'hours',5);self.put(other,'bom_first','2027-01-02');self.assertEqual(self.read()['rows'][other]['edit'],'all')
        with wf.database(self.path,True) as db:
            db.execute("UPDATE members SET role='admin' WHERE id=10")
            db.execute("UPDATE projects SET created_by=10 WHERE id=?",(self.pid,))
        self.put(other,'equipment','某开关柜',uid=10);self.put(ps.PROJECT_ROW,'makers','某开关厂',uid=10)
        # An archived project is read only for everyone.
        with wf.database(self.path,True) as db:
            db.execute("UPDATE projects SET status='closed' WHERE id=?",(self.pid,))
        self.refused(409,self.put,mine,'remarks','归档后',uid=1)
        self.assertEqual(self.read()['rows'][mine]['edit'],'')
        self.assertEqual(self.read()['rows'][mine]['can'],[])
        self.assertTrue(self.read()['closed'])

    def test_designer_rows_of_a_project_without_wbs(self):
        # Project 2 has no WBS items: 陈员工, 赵五 and 王六 each hold a task there.
        self.assertEqual(set(self.read(1,pid=2)['rows']),{'d6','d7','d8'})
        self.write(6,'PATCH','',dict(row='d6',field='progress_today',value='完成 I/O 点表初稿'),pid=2)
        self.assertEqual(set(self.read(6,pid=2)['rows']),{'d6'})
        self.refused(404,self.write,6,'PATCH','',dict(row='d7',field='remarks',value='x'),pid=2)
        self.refused(403,self.write,6,'PATCH','',dict(row='d6',field='hours',value=3),pid=2)
        self.assertEqual(self.read(1,pid=2)['rows']['d6']['values'],{'progress_today':'完成 I/O 点表初稿'})

    def test_money_columns_reach_only_administrators_and_the_creator(self):
        row,P=self.rows[0],ps.PROJECT_ROW
        self.put(P,'contract_amount',880000.5);self.put(P,'gross_margin',18.5);self.put(row,'remarks','公开备注')
        self.assertEqual(self.info(1)['values'],dict(contract_amount=880000.5,gross_margin=18.5))
        self.assertEqual(self.read(1)['rows'][row]['values'],dict(remarks='公开备注'))
        self.assertTrue(self.read(1)['money'])
        for uid in (2,4):
            sheet=self.read(uid)
            self.assertFalse(sheet['money'])
            self.assertEqual(sheet['rows'][row]['values'],{'remarks':'公开备注'});self.assertEqual(sheet['project']['values'],{})
            self.assertNotIn('880000',repr(sheet));self.assertNotIn('18.5',repr(sheet))
            for field in ps.MONEY_FIELDS:
                self.refused(403,self.read,uid,'/history',row=P,field=field)
                self.refused(403,self.put,P,field,1,uid=uid)
        self.assertEqual(self.read(1,'/history',row=P,field='gross_margin')['history'][0]['new'],18.5)
        # A lead cannot learn that the two rows of a merged flow differ in a field the lead may not see; here the
        # rows differ only in a remark, which everyone sees.
        self.put(self.rows[1],'remarks','另一备注')
        self.change('share',self.works[:2]);self.change('merge',self.works[:2],same_spec=True)
        self.assertEqual(self.read(1)['rows'][row]['mixed'],['remarks'])
        self.assertEqual(self.read(2)['rows'][row]['mixed'],['remarks'])
        # The creator of the project is its manager even without the administrator role.
        with wf.database(self.path,True) as db:
            db.execute('UPDATE projects SET created_by=2 WHERE id=?',(self.pid,))
        self.assertTrue(self.read(2)['money'])
        self.put(P,'gross_margin',20,uid=2)
        self.assertEqual(self.info(2)['values']['gross_margin'],20)

    def test_history_names_who_when_old_and_new(self):
        row=self.rows[0]
        self.put(row,'remarks','初稿');self.put(row,'remarks','二稿',uid=4);self.put(row,'remarks','二稿',uid=2);self.put(row,'remarks','',uid=2)
        entries=self.read(4,'/history',row=row,field='remarks')['history']
        self.assertEqual([(e['actor_id'],e['old'],e['new']) for e in entries],[(2,'二稿',None),(4,'初稿','二稿'),(1,None,'初稿')])
        self.assertTrue(all(len(e['at'])==19 for e in entries))
        self.assertEqual(self.read(1,'/history',row=row,field='hours')['history'],[])
        self.refused(404,self.read,1,'/history',row=row,field='nothing')
        # A second writer who still shows the old value is told so, and nothing is saved.
        self.put(row,'issues','缺少一次图',was='')
        self.refused(409,self.put,row,'issues','另一人同时填写',uid=4,was='')
        self.assertEqual(self.read()['rows'][row]['values']['issues'],'缺少一次图')
        # The revision moves with every saved change, so an open sheet can ask whether anything is new.
        revision=self.read()['revision']
        self.assertEqual(self.read(1,since=str(revision)),{'unchanged':True,'revision':revision})
        self.put(row,'issues','已补图',was='缺少一次图')
        self.assertGreater(self.read(1,since=str(revision))['revision'],revision)

    def test_a_block_is_saved_whole_or_not_at_all(self):
        cells=[dict(row=self.rows[r],field=f,value=f'{r}-{f}') for r in (0,1,2) for f in ('remarks','issues')]
        # A batch may write the project information together with the rows.
        cells.append(dict(row=ps.PROJECT_ROW,field='makers',value='某开关厂'))
        result=self.write(1,'POST','/batch',dict(cells=cells))
        self.assertEqual(result['changed'],7)
        self.assertEqual(result['project']['values'],{'makers':'某开关厂'})
        self.assertEqual(self.read()['rows'][self.rows[2]]['values'],{'remarks':'2-remarks','issues':'2-issues'})
        broken=[dict(row=self.rows[0],field='remarks',value='会被撤回'),dict(row=self.rows[1],field='hours',value='不是数字')]
        self.refused(400,self.write,1,'POST','/batch',dict(cells=broken))
        self.assertEqual(self.read()['rows'][self.rows[0]]['values']['remarks'],'0-remarks')
        self.refused(400,self.write,1,'POST','/batch',dict(cells=[]))
        # 张三 pastes over own rows and one that is not theirs: the whole block is refused.
        mixed=[dict(row=self.rows[0],field='remarks',value='a'),dict(row=self.rows[2],field='remarks',value='b')]
        self.refused(404,self.write,4,'POST','/batch',dict(cells=mixed))
        self.assertEqual(self.read()['rows'][self.rows[0]]['values']['remarks'],'0-remarks')

    def test_values_survive_merge_and_split(self):
        a,b,c=self.rows
        self.put(a,'remarks','A 的备注');self.put(b,'remarks','B 的备注');self.put(b,'hours',6)
        self.change('share',self.works[:2]);self.change('merge',self.works[:2],same_spec=True)
        sheet=self.read()['rows']
        # Merged: one row under both keys, the head's values, and the fields that differ are named.
        self.assertEqual(sheet[a],sheet[b]);self.assertEqual(sheet[a]['keys'],[a,b])
        self.assertEqual(sheet[a]['values'],{'remarks':'A 的备注'});self.assertEqual(sheet[a]['mixed'],['hours','remarks'])
        self.assertEqual(sheet[c]['keys'],[c])
        # A write to the merged row reaches every work of the flow, whichever key names the row.
        self.put(b,'hours',10);self.put(a,'issues','合并后填写',uid=4)
        sheet=self.read()['rows']
        self.assertEqual(sheet[a]['values'],{'remarks':'A 的备注','hours':10,'issues':'合并后填写'});self.assertEqual(sheet[a]['mixed'],['remarks'])
        self.assertEqual(len(self.read(1,'/history',row=a,field='issues')['history']),1)
        # Split: each item keeps what it held, including the value it had before the merge.
        self.change('split',self.works[:2])
        sheet=self.read()['rows']
        self.assertEqual(sheet[a]['values'],{'remarks':'A 的备注','hours':10,'issues':'合并后填写'})
        self.assertEqual(sheet[b]['values'],{'remarks':'B 的备注','hours':10,'issues':'合并后填写'})
        self.assertEqual((sheet[a]['mixed'],sheet[b]['mixed'],sheet[a]['keys'],sheet[b]['keys']),([],[],[a],[b]))
        self.assertEqual([e['new'] for e in self.read(1,'/history',row=b,field='hours')['history']],[10,6])

    def test_own_checklist_items_presets_and_merge(self):
        a,b,c=self.rows
        # A lead plans the checklist of the team's rows; the designer ticks items off and cannot change the list.
        added=self.write(2,'POST','/checks',dict(row=a,step='interface',preset=True))
        self.assertEqual(added['added'],6)
        self.assertEqual([i['label'] for i in added['rows'][a]['checks']],list(ps.CHECK_PRESETS['interface']))
        self.assertEqual(self.write(2,'POST','/checks',dict(row=a,step='interface',preset=True))['added'],0)
        self.assertEqual(self.write(1,'POST','/checks',dict(row=a,step='drawings',preset=True,skip=['底座','铺板']))['added'],5)
        self.refused(400,self.write,1,'POST','/checks',dict(row=a,step='bom',preset=True))
        item=self.write(1,'POST','/checks',dict(row=a,step='bom',label='BOM 初版',due_at='2027-02-10'))['rows'][a]['checks'][-1]
        self.assertEqual((item['step'],item['label'],item['due_at'],item['done']),('bom','BOM 初版','2027-02-10',False))
        self.refused(409,self.write,1,'POST','/checks',dict(row=a,step='bom',label='BOM 初版'))
        self.refused(400,self.write,1,'POST','/checks',dict(row=a,step='bom',label='  '))
        self.refused(400,self.write,1,'POST','/checks',dict(row=a,step='bom',label='x',due_at='2027-13-01'))
        self.refused(400,self.write,1,'POST','/checks',dict(row=a,step='nothing',label='x'))
        self.refused(403,self.write,4,'POST','/checks',dict(row=a,step='bom',label='设计人自加'))
        self.refused(403,self.write,4,'PATCH',f"/checks/{item['id']}",dict(label='改名'))
        self.refused(403,self.write,4,'DELETE',f"/checks/{item['id']}",{})
        self.refused(404,self.write,6,'PATCH',f"/checks/{item['id']}",dict(done=True))
        done=self.write(4,'PATCH',f"/checks/{item['id']}",dict(done=True))['rows'][a]['checks'][-1]
        self.assertTrue(done['done'])
        self.assertEqual(self.read(1,'/history',row=a,field='check:bom')['history'][0],
                         {'old':'BOM 初版 · 2027-02-10','new':'BOM 初版 · 2027-02-10 · 已完成','actor_id':4,'at':self.read(1,'/history',row=a,field='check:bom')['history'][0]['at']})
        # Merged flow: the row shows the union; an item is done only when every item of the flow holds it done.
        self.write(1,'POST','/checks',dict(row=b,step='bom',label='B 独有'))
        self.change('share',self.works[:2]);self.change('merge',self.works[:2],same_spec=True)
        merged={i['label']:i for i in self.read()['rows'][b]['checks'] if i['step']=='bom'}
        self.assertEqual(set(merged),{'BOM 初版','B 独有'});self.assertFalse(merged['BOM 初版']['done'])
        # Adding to the merged row gives the item to every work that lacks it; ticking then covers the whole flow.
        self.write(1,'POST','/checks',dict(row=a,step='bom',label='BOM 初版'))
        merged={i['label']:i for i in self.read()['rows'][a]['checks'] if i['step']=='bom'}
        self.assertFalse(merged['BOM 初版']['done'])
        self.write(4,'PATCH',f"/checks/{merged['BOM 初版']['id']}",dict(done=True))
        self.assertTrue({i['label']:i for i in self.read()['rows'][b]['checks']}['BOM 初版']['done'])
        self.write(1,'PATCH',f"/checks/{merged['BOM 初版']['id']}",dict(label='BOM 终版',due_at=''))
        self.change('split',self.works[:2])
        after={key:sorted(i['label'] for i in self.read()['rows'][key]['checks'] if i['step']=='bom') for key in (a,b)}
        self.assertEqual(after,{a:['BOM 终版'],b:['B 独有','BOM 终版']})
        last=next(i for i in self.read()['rows'][b]['checks'] if i['label']=='B 独有')
        self.write(1,'DELETE',f"/checks/{last['id']}",{})
        self.refused(404,self.write,1,'DELETE',f"/checks/{last['id']}",{})
        self.assertEqual([i['label'] for i in self.read()['rows'][b]['checks']],['BOM 终版'])
        self.assertEqual(self.read()['rows'][c]['checks'],[])

    def test_sheet_data_goes_with_its_project(self):
        with wf.database(self.path,True) as db:
            owner=wf.one(db,'members',1)
            pid=wf.save_project(db,owner,dict(code='GONE',name='待删除项目',status='active'))
            wf.create_tasks(db,owner,dict(project_id=pid,assignee_ids=[6],title='临时任务',description='说明',due_at='2099-01-01'))
        self.write(1,'PATCH','',dict(row='d6',field='remarks',value='会随项目删除'),pid=pid)
        self.write(1,'POST','/checks',dict(row='d6',step='output',label='装箱单'),pid=pid)
        count=lambda db:[db.execute(f'SELECT COUNT(*) FROM {table} WHERE project_id=?',(pid,)).fetchone()[0]
                         for table in ('plan_sheet_values','plan_sheet_checks','plan_sheet_history')]
        with wf.database(self.path,True) as db:
            self.assertEqual(count(db),[1,1,2])
            wf.delete_project(db,wf.one(db,'members',1),pid,{'confirm':'GONE'})
            self.assertEqual(count(db),[0,0,0])
        self.refused(404,self.read,1,pid=pid)
        # A member who wrote to the sheet can still be removed from the directory.
        with wf.database(self.path,True) as db:
            new=wf.create_member(db,dict(username='temp-lead',name='临时组长',role='admin',team='管理',password='test-password-1234'),wf.one(db,'members',1))
        with wf.database(self.path,True) as db:
            db.execute('UPDATE projects SET reviewer_id=? WHERE id=?',(new,self.pid))
            db.execute("UPDATE members SET role='admin' WHERE id=10")
        self.put(self.rows[0],'remarks','由临时账号填写',uid=new)
        with wf.database(self.path,True) as db:
            db.execute('UPDATE projects SET reviewer_id=NULL WHERE id=?',(self.pid,))
            self.assertTrue(wf.delete_member(db,wf.one(db,'members',1),new)['deleted'])
        self.assertEqual(self.read(1,'/history',row=self.rows[0],field='remarks')['history'][0]['actor_id'],None)

    def test_a_project_adds_fields_of_its_own(self):
        """11 December 2026: people add the fields they need, as in Notion; the fixed list is not the limit."""
        self.assertTrue(self.read(4)['add']);self.assertTrue(self.read(1)['add'])
        # 张三 writes rows of the project, so he may add a field; every type is stored and read back typed.
        made=self.write(4,'POST','/fields',dict(label='客户确认',type='bool'))
        key=made['field'];self.assertRegex(key,r'^x\d+$')
        field=next(f for f in made['fields'] if f['key']==key)
        self.assertEqual((field['label'],field['type'],field['level'],field['source'],field['own'],field['manage']),('客户确认','bool','row','manual',True,True))
        self.assertIn(key,made['rows'][self.rows[0]]['can'])
        self.assertEqual(self.put(self.rows[0],key,True,uid=4)['rows'][self.rows[0]]['values'][key],True)
        for kind,value,back in (('text','现场改线','现场改线'),('number',12.5,12.5),('date','2099-03-01','2099-03-01'),('person','@4','@4')):
            other=self.write(1,'POST','/fields',dict(label=f'字段{kind}',type=kind))['field']
            self.assertEqual(self.put(self.rows[0],other,value)['rows'][self.rows[0]]['values'][other],back)
        self.refused(400,self.put,self.rows[0],key,'是')
        # The history of an own field reads as any other.
        self.assertEqual(self.read(1,'/history',row=self.rows[0],field=key)['history'][0]['new'],True)
        # A name is used once; a fixed field's name cannot be taken; an unknown type is refused.
        self.refused(409,self.write,1,'POST','/fields',dict(label='客户确认',type='text'))
        self.refused(409,self.write,1,'POST','/fields',dict(label='备注',type='text'))
        self.refused(400,self.write,1,'POST','/fields',dict(label='别的',type='file'))
        self.refused(400,self.write,1,'POST','/fields',dict(label='',type='text'))
        # 陈员工 holds other rows: he fills the field on his own row, not on 张三's, and does not rename it.
        self.assertEqual(self.put(self.rows[2],key,False,uid=6)['rows'][self.rows[2]]['values'][key],False)
        self.refused(404,self.put,self.rows[0],key,False,uid=6)
        self.refused(403,self.write,6,'PATCH',f'/fields/{key}',dict(label='改名'))
        self.assertFalse(next(f for f in self.read(6)['fields'] if f['key']==key)['manage'])
        # The person who added it renames it; the lead and the owner may too. The sheet's revision moves each time.
        before=self.read()['revision']
        renamed=self.write(4,'PATCH',f'/fields/{key}',dict(label='客户已确认'))
        self.assertEqual(next(f for f in renamed['fields'] if f['key']==key)['label'],'客户已确认')
        self.assertGreater(renamed['revision'],before)
        self.assertTrue(next(f for f in self.read(2)['fields'] if f['key']==key)['manage'])
        # A field belongs to its project: another project neither lists it nor takes a value for it.
        with wf.database(self.path,True) as db:
            owner=wf.one(db,'members',1)
            pid=wf.save_project(db,owner,dict(code='OTHER',name='另一个项目',status='active'))
            wf.create_tasks(db,owner,dict(project_id=pid,assignee_ids=[6],title='临时任务',description='说明',due_at='2099-01-01'))
        self.assertNotIn(key,{f['key'] for f in self.read(1,pid=pid)['fields']})
        self.refused(404,self.write,1,'PATCH','',dict(row='d6',field=key,value=True),pid=pid)
        self.refused(404,self.write,1,'DELETE',f'/fields/{key}',{},pid=pid)
        # Deleting the field removes its values; the key is never given to a later field.
        gone=self.write(1,'DELETE',f'/fields/{key}',{})
        self.assertNotIn(key,{f['key'] for f in gone['fields']});self.assertNotIn(key,gone['rows'][self.rows[0]]['values'])
        with wf.database(self.path) as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM plan_sheet_values WHERE field=?',(key,)).fetchone()[0],0)
        self.refused(404,self.put,self.rows[0],key,True)
        again=self.write(1,'POST','/fields',dict(label='客户确认',type='bool'))['field']
        self.assertNotEqual(again,key)
        # No more than the limit per project, and nothing on a closed project.
        have=len([f for f in self.read()['fields'] if f.get('own')])
        for n in range(ps.OWN_LIMIT-have):
            self.write(1,'POST','/fields',dict(label=f'补充{n}',type='text'))
        self.refused(400,self.write,1,'POST','/fields',dict(label='超出',type='text'))
        with wf.database(self.path,True) as db:
            db.execute("UPDATE projects SET status='closed' WHERE id=?",(self.pid,))
        self.assertFalse(self.read(1)['add'])
        self.refused(409,self.write,1,'POST','/fields',dict(label='归档后',type='text'))
        # The fields go with the project.
        with wf.database(self.path,True) as db:
            db.execute("UPDATE projects SET status='active' WHERE id=?",(self.pid,))
            wf.delete_project(db,wf.one(db,'members',1),self.pid,{'confirm':'TEST'})
            self.assertEqual(db.execute('SELECT COUNT(*) FROM plan_sheet_fields WHERE project_id=?',(self.pid,)).fetchone()[0],0)

    def test_state_payload_is_unchanged_by_the_sheet(self):
        with wf.database(self.path) as db:
            before=wf.state(db,wf.one(db,'members',1))
        self.put(self.rows[0],'remarks','不进入 state');self.write(1,'POST','/checks',dict(row=self.rows[0],step='interface',preset=True))
        with wf.database(self.path) as db:
            after=wf.state(db,wf.one(db,'members',1))
        self.assertEqual(before,after)

    def test_wbs_suite_still_passes(self):
        import test_wbs
        suite=unittest.defaultTestLoader.loadTestsFromTestCase(test_wbs.WbsTests)
        result=unittest.TestResult();suite.run(result)
        # V2 shipped 22 tests; other version 60 work may add more.
        self.assertGreaterEqual(result.testsRun,22)
        self.assertEqual((result.errors,result.failures),([],[]))


if __name__=='__main__':unittest.main()
