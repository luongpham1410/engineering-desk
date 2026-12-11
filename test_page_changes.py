import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

import project_files as files
import workflow as wf
from pdf_tools import fitz,revise_pages,sheet_identity
from test_controlled import sample


class PageRevisions(unittest.TestCase):
    def test_closed_card_auto_replaces_the_matching_title_block_page(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);db=root/'demo.db';wf.initialize(db,True)
            def book(path,items):
                with fitz.open() as doc:
                    for code,page_number,body in items:
                        page=doc.new_page(width=500,height=300)
                        page.insert_text((30,35),body)
                        page.insert_text((30,270),f'图样代号 {code}  图纸页码 {page_number}/44',fontname='china-s')
                        page.insert_text((30,285),'第 1 页 共 1 页',fontname='china-s')
                    doc.save(path)
            original=root/'closed-book.pdf'
            book(original,[('2T.W0328.DL,01YL',13,'Original page one'),
                           ('2T.W0328.DL,02YL',14,'Original page two')])
            incoming=root/'page-two-revision.pdf'
            book(incoming,[('2T.W0328.DL,02YL',14,'Revised page two')])
            with wf.database(db,True) as conn:
                user=wf.one(conn,'members',5)
                fid=files.save(conn,user,1,5,'interface',None,None,0,original.name,original)['id']
                did=files.submit(conn,user,1,fid,dict(version=1,reviewer_id=6))['drawing_id']
                conn.execute("UPDATE drawings SET status='stamped',stamp_provider='controlled',stamped_pdf=? WHERE id=?",
                             (original.read_bytes(),did))
            result=files.partial_upload(db,user,1,fid,1,incoming.name,incoming,automatic=True)
            self.assertEqual(result['version'],2)
            with wf.database(db) as conn:
                filename,blob=files.download(conn,user,1,fid,2)
                data=blob.read();blob.close()
            with fitz.open(stream=data,filetype='pdf') as merged:
                self.assertEqual(len(merged),2)
                self.assertIn('Original page one',merged[0].get_text())
                self.assertIn('Revised page two',merged[1].get_text())
                self.assertNotIn('Original page two',merged[1].get_text())

    def test_chinese_title_block_code_and_drawing_sheet_number(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            def sheet(path,code,page_number,body):
                with fitz.open() as doc:
                    page=doc.new_page(width=500,height=300)
                    page.insert_text((30,35),body)
                    page.insert_text((30,270),f'图样代号 {code}  图纸页码 {page_number}/44',fontname='china-s')
                    page.insert_text((30,285),'第 1 页 共 1 页',fontname='china-s')
                    doc.save(path)
            original=root/'first-issue.pdf'
            sheet(original,'2T.W0328.DL,01YL',13,'Original page one')
            with fitz.open(original) as doc:
                self.assertEqual(sheet_identity(doc[0]),'2T.W0328.DL,01YL · 13')
            # The changed page retains its title-block identity while the generic
            # "第 1 页 / 共 1 页" field must not override its 13/44 drawing index.
            incoming=root/'changed-sheet.pdf'
            sheet(incoming,'2T.W0328.DL,01YL',13,'Revised page one')
            base=root/'book.pdf'
            with fitz.open() as doc:
                doc.insert_pdf(fitz.open(original))
                second=doc.new_page(width=500,height=300)
                second.insert_text((30,35),'Original page two')
                second.insert_text((30,270),'图样代号 2T.W0328.DL,02YL  图纸页码 14/44')
                doc.save(base)
            merged=root/'merged.pdf'
            plan=revise_pages(base,incoming)
            self.assertEqual(plan['targets'],[1])
            revise_pages(base,incoming,plan['targets'],merged)
            with fitz.open(merged) as result:
                self.assertEqual(len(result),2)
                self.assertIn('Revised page one',result[0].get_text())
                self.assertIn('Original page two',result[1].get_text())

    def test_sheet_numbers_ambiguous_codes_and_mixed_geometry(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            def sheets(name,codes):
                path=root/name
                with fitz.open() as doc:
                    for i,code in enumerate(codes):
                        page=doc.new_page(width=350+50*i,height=200+10*i)
                        page.insert_text((10,25),code);page.set_rotation(i%4*90)
                    doc.save(path)
                return path
            base=sheets('base.pdf',['Drawing No: QA-11\nSheet 1 of 2','Drawing No: QA-11\nSheet 2 of 2','Drawing No: QA-13'])
            patch=sheets('patch.pdf',['Drawing No: QA-11\nSheet 2 of 2','Drawing No: QA-14']);merged=root/'merged.pdf'
            self.assertEqual(revise_pages(base,patch)['targets'],[2,0]);revise_pages(base,patch,[2,0],merged)
            with fitz.open(base) as old,fitz.open(patch) as delta,fitz.open(merged) as result:
                for given,expected in zip(result,(old[0],delta[0],old[2],delta[1])):
                    self.assertEqual(given.rect,expected.rect)
                    self.assertEqual(given.get_pixmap().samples,expected.get_pixmap().samples)
            ambiguous=sheets('unknown.pdf',['Drawing No: QA-11','scan'])
            self.assertEqual(revise_pages(base,ambiguous)['targets'],[None,None])
            same=sheets('duplicates.pdf',['Drawing No: QA-13','Drawing No: QA-13'])
            self.assertEqual(revise_pages(base,same)['targets'],[None,None])

    def test_author_can_revise_before_first_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);db=root/'demo.db';wf.initialize(db,True)
            original=root/'QA.pdf';original.write_bytes(sample('base',3,['QA-01','QA-02','QA-03']))
            with wf.database(db,True) as conn:
                user=wf.one(conn,'members',5);fid=files.save(conn,user,1,5,'interface',None,None,0,original.name,original)['id']
            patch=root/'patch.pdf';patch.write_bytes(sample('renamed',1,['QA-21']))
            files.partial_upload(db,user,1,fid,1,patch.name,patch,targets=[2])
            patch.write_bytes(sample('original number',1,['QA-02']))
            self.assertEqual(files.partial_upload(db,user,1,fid,2,patch.name,patch)['targets'],[2])
            files.partial_upload(db,user,1,fid,2,patch.name,patch,automatic=True)
            with wf.database(db,True) as conn:
                ed=files.card_edition(conn,fid,3)
                self.assertEqual([p['label'] for p in ed['pages']],['V0.01','V0.03','V0.01'])
                drawing=files.submit(conn,user,1,fid,dict(version=3,checker_id=3,reviewer_id=6))['drawing_id']
                issued=files.drawing_edition(conn,drawing,1,releasing=True)
                self.assertEqual([p['label'] for p in issued['pages']],['V1.0']*3)


def run_ui(script):
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);db=root/'demo.db';wf.initialize(db,True)
        if script=='test_page_changes_ui.cjs':
            source=root/'QA-book.pdf';data=sample('Base',3,['QA-01','QA-02','QA-03']);source.write_bytes(data)
            (root/'delta.pdf').write_bytes(sample('Delta',2,['QA-02','QA-04']));(root/'scan.pdf').write_bytes(sample('Scan',1))
            with wf.database(db,True) as conn:
                user=wf.one(conn,'members',5);fid=files.save(conn,user,1,5,'interface',None,None,0,source.name,source)['id']
                did=files.submit(conn,user,1,fid,dict(version=1,checker_id=3,reviewer_id=6))['drawing_id']
                wf.set_version_pdf(conn,did,1,'ready',data,3)
                conn.execute("UPDATE drawings SET status='stamped',stamp_provider='controlled',stamped_pdf=? WHERE id=?",(data,did))
        env={**os.environ,'DESK_DATA':str(root/'data'),'PYTHONIOENCODING':'utf-8'}
        with subprocess.Popen([sys.executable,'-B','-u','server.py','--demo','--db',str(db),'--port','0'],env=env,
                              stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf8') as proc:
            try:
                url=next(line[line.index('http://127.0.0.1:'):].strip() for line in proc.stdout if 'http://127.0.0.1:' in line)
                args=[str(root)] if script=='test_page_changes_ui.cjs' else []
                subprocess.run([shutil.which('node'),script,url,*args],check=True,env=env,timeout=150)
            finally:
                proc.terminate();proc.wait(10)


if __name__=='__main__':
    if len(sys.argv)==2 and sys.argv[1] in ('test_page_changes_ui.cjs','test_project_files_ui.cjs'):
        run_ui(sys.argv[1])
    else:
        unittest.main()
