"""Terminate only the hidden CAD instance created for one job.

Run with the bundled CAD runtime:
    runtime/python.exe cad_cleanup.py <job folder>
"""
import os
import sys
from pathlib import Path

TOOL_HOME = Path(os.environ.get('CAD_PDF_HOME') or Path(__file__).resolve().parents[1] / 'tuxu-cad-pdf')
sys.path[:0] = [str(TOOL_HOME), str(TOOL_HOME / 'vendor')]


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


if __name__ == '__main__':
    cleanup(sys.argv[1])
