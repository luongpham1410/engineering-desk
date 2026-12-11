"""Native, host-only browsing of the published project storage index."""
import json
import os
from datetime import datetime
from tkinter import StringVar, ttk

from host_storage import CARDS, checked_path, storage_root


def volume(size):
    for unit in ('B','KB','MB','GB'):
        if size<1024 or unit=='GB':
            return f'{size:.0f} {unit}' if unit=='B' else f'{size:.1f} {unit}'
        size/=1024


class StorageView(ttk.Frame):
    def __init__(self,parent,database):
        super().__init__(parent,padding=(12,10))
        self.root_dir=storage_root(database)
        self.index_time=None
        self.tree_data={'projects':{},'members':{}}
        self.paths={}
        self.status=StringVar(value='正在读取存储目录')
        self.summary=StringVar()
        self.columnconfigure(0,weight=1)
        self.rowconfigure(1,weight=1)
        head=ttk.Frame(self)
        head.grid(sticky='ew',pady=(0,8));head.columnconfigure(0,weight=1)
        ttk.Label(head,textvariable=self.summary,font=('Microsoft YaHei UI',11,'bold')).grid(row=0,column=0,sticky='w')
        ttk.Button(head,text='打开存储根目录',command=lambda:self.open_folder('.')).grid(row=0,column=1)
        body=ttk.Panedwindow(self,orient='horizontal')
        body.grid(row=1,column=0,sticky='nsew')
        self.people=self.make_list(body,('name','size'),('设计人员','资料大小'),(125,85),False,1)
        self.folders=self.make_list(body,('files','versions','seals','size'),('文件','版本','受控件','资料大小'),(58,58,65,85),True,3)
        self.people.bind('<<TreeviewSelect>>',lambda _:self.show_projects())
        self.folders.bind('<Double-1>',self.open_row)
        self.folders.bind('<Return>',lambda _:self.open_selected())
        foot=ttk.Frame(self)
        foot.grid(row=2,column=0,sticky='ew',pady=(8,0));foot.columnconfigure(0,weight=1)
        ttk.Label(foot,textvariable=self.status,wraplength=590).grid(row=0,column=0,sticky='w')
        self.open_btn=ttk.Button(foot,text='打开选中文件夹',command=self.open_selected)
        self.open_btn.grid(row=0,column=1)
        self.folders.bind('<<TreeviewSelect>>',lambda _:self.update_button())
        self.update_button()

    def make_list(self,parent,columns,labels,widths,tree,weight):
        frame=ttk.Frame(parent,padding=(0,0,6,0))
        frame.rowconfigure(0,weight=1);frame.columnconfigure(0,weight=1)
        parent.add(frame,weight=weight)
        widget=ttk.Treeview(frame,columns=columns,show='tree headings' if tree else 'headings',selectmode='browse')
        if tree:
            widget.heading('#0',text='项目 / 框架卡片 / 设计人员',anchor='w')
            widget.column('#0',width=282,minwidth=165)
        for column,text,width in zip(columns,labels,widths):
            anchor='w' if column=='name' else 'center'
            widget.heading(column,text=text,anchor=anchor)
            widget.column(column,width=width,minwidth=45,anchor=anchor,stretch=column=='name')
        widget.tag_configure('project',background='#eaf2f3',foreground='#153f43',font=('Microsoft YaHei UI',10,'bold'))
        widget.tag_configure('empty',foreground='#616b73')
        scroll=ttk.Scrollbar(frame,command=widget.yview)
        scroll.grid(row=0,column=1,sticky='ns')
        widget.configure(yscrollcommand=scroll.set)
        widget.grid(row=0,column=0,sticky='nsew')
        return widget

    def refresh(self,snap):
        status=snap.get('storage') or {}
        try:
            path=checked_path(self.root_dir,'.storage-index.json')
            modified=path.stat().st_mtime_ns
            if self.index_time!=modified:
                self.tree_data=json.loads(path.read_text('utf-8'))['tree']
                self.populate()
                self.index_time=modified
        except FileNotFoundError:
            pass
        except (OSError,ValueError,KeyError) as exc:
            self.status.set(f'存储目录读取失败 · {exc}')
            return
        if status.get('state')=='error':
            self.status.set('同步待处理 · '+status['error'])
        elif status.get('at'):
            self.status.set('同步完成  '+datetime.fromtimestamp(status['at']).strftime('%H:%M:%S')+'    双击目录可打开')
        else:
            self.status.set('正在同步' if status else '服务离线或等待存储同步')

    def populate(self):
        previous=self.people.selection()
        self.people.delete(*self.people.get_children())
        members=self.tree_data['members']
        totals={uid:0 for uid in members}
        for p in self.tree_data['projects'].values():
            for c in p['cards'].values():
                for uid,row in c['people'].items():
                    totals[uid]+=row['size']
        self.people.insert('','end',iid='all',values=('全部人员',volume(sum(totals.values()))),tags=('project',))
        for uid in sorted(members,key=lambda u:(-totals[u],members[u],u)):
            self.people.insert('','end',iid=uid,values=(members[uid],volume(totals[uid])),tags=() if totals[uid] else ('empty',))
        self.people.selection_set(previous[0] if previous and self.people.exists(previous[0]) else 'all')
        self.show_projects()

    def show_projects(self):
        selected=self.people.selection()
        if not selected:return
        uid=selected[0]
        tree=self.folders
        opened={key for key in self.paths if tree.exists(key) and tree.item(key,'open')}
        prior=tree.selection()
        first=not self.paths
        tree.delete(*tree.get_children())
        self.paths={}
        total=[0]*4;count=0
        for pid,project in self.tree_data['projects'].items():
            if uid!='all' and int(uid) not in project['assigned'] and not any(uid in c['people'] for c in project['cards'].values()):
                continue
            count+=1
            project_key='p'+str(pid)
            tree.insert('','end',iid=project_key,text=project['name'],open=first or project_key in opened or uid!='all',tags=('project',))
            self.paths[project_key]=project['path']
            project_totals=[0]*4
            for key,caption in CARDS.items():
                if key not in project['cards']:continue
                card=project['cards'][key];ck=project_key+key
                tree.insert(project_key,'end',iid=ck,text=caption,open=ck in opened)
                self.paths[ck]=card['path']
                card_totals=[0]*4
                for person,r in card['people'].items():
                    if uid not in ('all',person):continue
                    values=[r[k] for k in ('files','versions','seals','size')]
                    dk=ck+'-'+person
                    tree.insert(ck,'end',iid=dk,text=self.tree_data['members'][person],values=(*values[:3],volume(values[3])))
                    self.paths[dk]=r['path']
                    if uid==person:self.paths[ck]=r['path']
                    card_totals=[a+b for a,b in zip(card_totals,values)]
                tree.item(ck,values=(*card_totals[:3],volume(card_totals[3])),tags=() if card_totals[1] else ('empty',))
                project_totals=[a+b for a,b in zip(project_totals,card_totals)]
            tree.item(project_key,values=(*project_totals[:3],volume(project_totals[3])))
            total=[a+b for a,b in zip(total,project_totals)]
        self.summary.set(f"{self.tree_data['members'].get(uid,'全部人员')}  ·  {count} 个项目    {total[0]} 份文件    {total[1]} 个版本    {volume(total[3])}")
        if prior and tree.exists(prior[0]):tree.selection_set(prior[0])
        self.update_button()

    def update_button(self):
        self.open_btn.state(['!disabled'] if self.folders.selection() else ['disabled'])

    def open_row(self,event):
        if 'indicator' in self.folders.identify_element(event.x,event.y):return
        key=self.folders.identify_row(event.y)
        if key in self.paths:self.open_folder(self.paths[key])
        return 'break'

    def open_selected(self):
        selection=self.folders.selection()
        if selection:self.open_folder(self.paths[selection[0]])

    def open_folder(self,relative):
        try:
            path=checked_path(self.root_dir,relative)
            if not path.is_dir():raise FileNotFoundError('目录尚未生成，请等待同步。')
            os.startfile(str(path),'open')
        except (OSError,ValueError) as exc:
            self.status.set(str(exc))
