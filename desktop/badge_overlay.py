"""An owned, click-through WPF surface for the badge's antialiased desktop edge."""
import ctypes
from ctypes import wintypes


class BadgeOverlay:
    def __init__(self, form):
        import clr
        for assembly in ('WindowsBase', 'PresentationCore', 'PresentationFramework'):
            clr.AddReference(assembly + ', Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35')
        from System.Windows import CornerRadius, FontWeights, HorizontalAlignment, VerticalAlignment
        from System.Windows.Controls import Border, TextBlock, Viewbox
        from System.Windows.Interop import HwndSource, HwndSourceParameters
        from System.Windows.Media import Brushes, Color, FontFamily, SolidColorBrush, Stretch

        self.form = form
        self.state = None
        self.number = TextBlock()
        self.number.FontFamily = FontFamily('Segoe UI')
        self.number.FontWeight = FontWeights.Bold
        self.number.Foreground = Brushes.White
        self.number.HorizontalAlignment = HorizontalAlignment.Center
        self.number.VerticalAlignment = VerticalAlignment.Center
        circle = Border()
        circle.Width = circle.Height = 28
        circle.CornerRadius = CornerRadius(14)
        circle.Background = SolidColorBrush(Color.FromRgb(190, 52, 67))
        circle.Child = self.number
        visual = Viewbox()
        visual.Stretch = Stretch.Uniform
        visual.Child = circle

        options = HwndSourceParameters('EngineeringDesk.Badge')
        options.WindowStyle = -2147483648  # WS_POPUP; ParentWindow is the owner, not a clipping parent.
        options.ExtendedWindowStyle = 0x08000000 | 0x00000080 | 0x00000020  # no activate, tool, click-through
        options.ParentWindow = form.Handle
        options.UsesPerPixelOpacity = True
        options.SetSize(2, 2)
        self.source = HwndSource(options)
        self.hwnd = wintypes.HWND(self.source.Handle.ToInt64())
        try:
            self.source.RootVisual = visual
            form.LocationChanged += self.place
            form.VisibleChanged += self.place
            form.HandleDestroyed += self.close
        except Exception:
            self.source.Dispose()
            raise

    def update(self, state):
        if state == self.state:
            return
        self.state = state
        if state:
            label = state[3]
            self.number.FontSize = 11 if label == '99+' else 14
            self.number.Text = label
        self.place()

    def place(self, *_):
        if not self.source:
            return
        if not self.state or not self.form.Visible:
            ctypes.windll.user32.ShowWindow(self.hwnd, 0)
            return
        x, y, size, _ = self.state
        origin = wintypes.POINT()
        if ctypes.windll.user32.ClientToScreen(wintypes.HWND(self.form.Handle.ToInt64()), ctypes.byref(origin)):
            ctypes.windll.user32.SetWindowPos(self.hwnd, wintypes.HWND(0), origin.x+x, origin.y+y,
                                              size, size, 0x0010 | 0x0040)  # no activate, show

    def close(self, *_):
        if self.source:
            self.form.LocationChanged -= self.place
            self.form.VisibleChanged -= self.place
            self.form.HandleDestroyed -= self.close
            self.source.Dispose()
            self.source = None
