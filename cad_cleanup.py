"""Terminate only the hidden CAD instance created for one job.

Run with the bundled CAD runtime:
    runtime/python.exe cad_cleanup.py <job folder>
    runtime/python.exe cad_cleanup.py --orphans
"""
import os
import sys
from pathlib import Path

TOOL_HOME = Path(os.environ.get('CAD_PDF_HOME', r'F:/tuxu-cad-pdf'))
sys.path.insert(0, str(TOOL_HOME))


def cleanup(folder):
    folder = Path(folder)
    try:
        from cad_lifecycle import cleanup_owned_cad
        from pdf_plotter import cleanup_plotter
        from job_storage import cleanup_staging
    except Exception as exc:  # noqa: BLE001 - cleanup must never raise
        print(f'cleanup import failed: {exc}')
        return
    for step in (cleanup_owned_cad, cleanup_plotter, cleanup_staging):
        try:
            step(folder)
        except Exception as exc:  # noqa: BLE001
            print(f'{step.__name__}: {exc}')


def orphans():
    """Kill hidden automation instances left behind by an interrupted conversion.

    The user's own window is launched with /dde and always has a window title,
    so it is never matched here.
    """
    try:
        import psutil
    except Exception as exc:  # noqa: BLE001
        print(f'psutil unavailable: {exc}')
        return
    killed = 0
    for process in psutil.process_iter(['pid', 'name', 'cmdline']):
        try:
            if (process.info['name'] or '').lower() != 'zwcad.exe':
                continue
            command = ' '.join(process.info['cmdline'] or [])
            if '/Automation' not in command:
                continue
            process.terminate()
            process.wait(5)
            killed += 1
        except Exception:  # noqa: BLE001 - a disappearing process is fine
            continue
    print(f'orphans cleaned: {killed}')


if __name__ == '__main__':
    if sys.argv[1] == '--orphans':
        orphans()
    else:
        cleanup(sys.argv[1])
