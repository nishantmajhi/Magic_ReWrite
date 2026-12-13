// The Windows file dialog's name box and buttons, through window messages.
// UI Automation lists the dialog's controls but exposes no patterns on them
// when the dialog belongs to WebView2's browser process, so drive.ps1 types
// the name and presses the buttons the classic way.
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class FileDialog
{
    delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc proc, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wParam, string lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wParam, StringBuilder lParam);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr dialog, int id);

    const uint WM_SETTEXT = 0x000C, WM_GETTEXT = 0x000D, BM_CLICK = 0x00F5;
    public const int IDOK = 1, IDCANCEL = 2;

    // The visible edit box of the file name: control 1148 in an Open dialog,
    // 1001 in a Save dialog.
    public static IntPtr NameBox(IntPtr dialog)
    {
        IntPtr found = IntPtr.Zero;
        EnumChildWindows(dialog, (h, l) =>
        {
            var cls = new StringBuilder(64);
            GetClassName(h, cls, cls.Capacity);
            int id = GetDlgCtrlID(h);
            if (cls.ToString() == "Edit" && (id == 1148 || id == 1001) && IsWindowVisible(h))
            {
                found = h;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static string GetText(IntPtr hwnd)
    {
        var s = new StringBuilder(1024);
        SendMessage(hwnd, WM_GETTEXT, (IntPtr)s.Capacity, s);
        return s.ToString();
    }

    public static void SetText(IntPtr hwnd, string text)
    {
        SendMessage(hwnd, WM_SETTEXT, IntPtr.Zero, text);
    }

    // Press a button of the dialog: OK (Open or Save) or Cancel. Posted, as
    // the dialog does not return from a click until it closes.
    public static bool Press(IntPtr dialog, int button)
    {
        IntPtr b = GetDlgItem(dialog, button);
        return b != IntPtr.Zero && PostMessage(b, BM_CLICK, IntPtr.Zero, IntPtr.Zero);
    }
}
