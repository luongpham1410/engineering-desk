"""Isolated Microsoft Office to PDF conversion worker for card previews."""
import json
from pathlib import Path
import sys


def convert(source, target):
    import pythoncom
    import win32com.client

    source, target = Path(source).resolve(), Path(target).resolve()
    suffix = source.suffix.lower()
    target.parent.mkdir(parents=True, exist_ok=True)
    pythoncom.CoInitialize()
    app = None
    document = None
    try:
        if suffix in ('.doc', '.docx'):
            app = win32com.client.DispatchEx('Word.Application')
            app.Visible = False
            app.DisplayAlerts = 0
            app.AutomationSecurity = 3
            document = app.Documents.Open(
                str(source), ConfirmConversions=False, ReadOnly=True,
                AddToRecentFiles=False, NoEncodingDialog=True,
            )
            document.ExportAsFixedFormat(str(target), 17)
        elif suffix in ('.xls', '.xlsx', '.xlsm'):
            app = win32com.client.DispatchEx('Excel.Application')
            app.Visible = False
            app.DisplayAlerts = 0
            app.AskToUpdateLinks = False
            app.AutomationSecurity = 3
            document = app.Workbooks.Open(
                str(source), UpdateLinks=0, ReadOnly=True, AddToMru=False,
                IgnoreReadOnlyRecommended=True,
            )
            document.ExportAsFixedFormat(
                0, str(target), Quality=0, IncludeDocProperties=True,
                IgnorePrintAreas=False, OpenAfterPublish=False,
            )
        else:
            raise ValueError('不支持的 Office 文件格式。')
        if not target.is_file() or target.stat().st_size < 8 or not target.read_bytes().startswith(b'%PDF-'):
            raise RuntimeError('Office 没有生成有效的 PDF 文件。')
        print(json.dumps({'ok': True, 'size': target.stat().st_size}))
    finally:
        if document is not None:
            try:
                document.Close(False)
            except Exception:
                pass
        if app is not None:
            try:
                app.Quit()
            except Exception:
                pass
        pythoncom.CoUninitialize()


if __name__ == '__main__':
    try:
        convert(sys.argv[1], sys.argv[2])
    except Exception as exc:
        print(f'{type(exc).__name__}: {exc}', file=sys.stderr)
        raise
