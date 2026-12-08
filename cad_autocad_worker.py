"""Start the bundled worker with an AutoCAD document-interface compatibility fix."""

import json
import os
from pathlib import Path
import sys
from types import SimpleNamespace
from pythoncom import com_error


class AutoCADDocuments:
    def __init__(self, app, cast_to):
        self.app = app
        self.cast_to = cast_to

    def __iter__(self):
        return iter(self.app.Documents)

    def Open(self, filename, read_only):
        document = self.app.Documents.Open(filename, read_only)
        if callable(getattr(document, "SetVariable", None)):
            return document

        # Some AutoCAD 2024 registrations expose Open's return value as a generic
        # dispatch proxy. Resolve the document in the isolated instance by path.
        expected = os.path.normcase(os.path.realpath(filename))
        for candidate in (document, self.app.ActiveDocument):
            if not callable(getattr(candidate, "SetVariable", None)):
                try:
                    candidate = self.cast_to(candidate, "IAcadDocument")
                except (AttributeError, ValueError, com_error):
                    continue
            if os.path.normcase(os.path.realpath(candidate.FullName)) == expected:
                return candidate
        raise RuntimeError("AutoCAD could not expose the opened drawing's document interface.")


class AutoCADApplication:
    def __init__(self, app, cast_to):
        object.__setattr__(self, "_app", app)
        object.__setattr__(self, "Documents", AutoCADDocuments(app, cast_to))

    def __getattr__(self, name):
        return getattr(self._app, name)

    def __setattr__(self, name, value):
        setattr(self._app, name, value)


def main():
    sys.path.insert(0, os.environ["CAD_PDF_HOME"])
    import cad_worker
    import cad_batch
    import win32com.client

    client = win32com.client

    def dispatch(progid):
        app = client.DispatchEx(progid)
        return AutoCADApplication(app, client.CastTo) if progid.lower().startswith("autocad.") else app

    # cad_batch uses this binding only to create its owned CAD instance. Keep
    # the compatibility behavior local to the Engineering Desk worker process.
    cad_batch.win32com = SimpleNamespace(client=SimpleNamespace(DispatchEx=dispatch))
    folder = Path(sys.argv[1]).resolve()
    status = json.loads((folder / "status.json").read_text("utf-8"))
    if status.get("cadEngine", {}).get("family") == "autocad":
        configure_layout = cad_batch.configure_layout

        def configure_window(doc, app, sheet, plotter, stage, job):
            # AutoCAD requires an established plot window before PlotType can
            # become acWindow. The kernel sets the exact DCS bounds per page.
            layout = doc.Layouts.Item(sheet.layout)
            doc.ActiveLayout = layout
            layout.SetWindowToPlot(cad_worker.point(0, 0), cad_worker.point(sheet.width, sheet.height))
            return configure_layout(doc, app, sheet, plotter, stage, job)

        cad_batch.configure_layout = configure_window

        set_cropbox = cad_batch.fitz.Page.set_cropbox

        def set_plot_cropbox(page, bounds):
            # The plot window is measured on the displayed (possibly rotated)
            # page. PyMuPDF sets CropBox in the unrotated page coordinates.
            source = page.cropbox
            crop = bounds * page.derotation_matrix
            crop += (source.x0, source.y0, source.x0, source.y0)
            return set_cropbox(page, crop & source)

        cad_batch.fitz.Page.set_cropbox = set_plot_cropbox
    cad_worker.convert(folder)


if __name__ == "__main__":
    main()
