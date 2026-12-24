// Kleines Hilfsprogramm fürs Stream Deck, weil Electron keine Tasten an andere Programme schicken kann.
// main.js übersetzt es beim ersten Gebrauch mit dem Compiler, der in Windows steckt. Aufrufe: keys <Code> … | lock | open <Pfad oder Adresse>
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text; using System.Threading;
static class Tool {
  [StructLayout(LayoutKind.Sequential)] struct KEY { public ushort Vk, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit, Size = 40)] struct INPUT { [FieldOffset(0)] public int Type; [FieldOffset(8)] public KEY Key; }
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct MONITOR { public int Size; public RECT All, Work; public int Flags; }
  delegate bool Each(IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern uint SendInput(int n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll")] static extern bool LockWorkStation();
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr w);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w, int i);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out RECT r);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr w, int c);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr w, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITOR i);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

  static INPUT Press(int vk, bool up) {
    var i = new INPUT(); i.Type = 1; i.Key.Vk = (ushort)vk; i.Key.Scan = (ushort)MapVirtualKey((uint)vk, 0); // manche Spiele lesen nur den Scan-Code
    bool far = (vk >= 33 && vk <= 46) || vk == 91 || vk == 92 || vk >= 166 && vk <= 183;
    i.Key.Flags = (far ? 1u : 0) | (up ? 2u : 0);
    return i; }
  static bool Keys(List<int> codes) {
    foreach (var c in codes) SendInput(1, new[] { Press(c, false) }, 40);
    Thread.Sleep(30); // Spiele fragen die Tastatur nur einmal je Bild ab
    codes.Reverse(); uint sent = 0;
    foreach (var c in codes) sent += SendInput(1, new[] { Press(c, true) }, 40);
    return sent == codes.Count; }

  static List<IntPtr> Windows() {
    var list = new List<IntPtr>();
    EnumWindows((w, l) => { if (IsWindowVisible(w) && GetWindowTextLength(w) > 0 && (GetWindowLong(w, -20) & 0x80) == 0) list.Add(w); return true; }, IntPtr.Zero);
    return list; }
  // Holt ein Fenster vom zweiten Bildschirm auf den Hauptbildschirm.
  static void Home(IntPtr w) {
    var m = new MONITOR(); m.Size = Marshal.SizeOf(m); RECT r;
    if (!GetMonitorInfo(MonitorFromWindow(w, 2), ref m) || (m.Flags & 1) != 0 || !GetWindowRect(w, out r)) return;
    var from = m.Work; m.Size = Marshal.SizeOf(m); GetMonitorInfo(MonitorFromWindow(IntPtr.Zero, 1), ref m); var to = m.Work;
    bool big = IsZoomed(w); if (big) { ShowWindow(w, 9); GetWindowRect(w, out r); }
    int cx = Math.Min(r.R - r.L, to.R - to.L), cy = Math.Min(r.B - r.T, to.B - to.T);
    int x = Math.Max(to.L, Math.Min(to.R - cx, to.L + r.L - from.L)), y = Math.Max(to.T, Math.Min(to.B - cy, to.T + r.T - from.T));
    SetWindowPos(w, IntPtr.Zero, x, y, cx, cy, 0x14); if (big) ShowWindow(w, 3); }

  static int Open(string what) {
    var before = new HashSet<IntPtr>(Windows()); var front = GetForegroundWindow(); bool raised = false;
    Keys(new List<int> { 0x87 }); AllowSetForegroundWindow(-1); // F24 hat keine Wirkung, danach darf das neue Fenster nach vorn
    try { using (Process.Start(new ProcessStartInfo(what) { UseShellExecute = true, WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile) })) { } } catch { return 2; }
    var t = Stopwatch.StartNew();
    while (t.ElapsedMilliseconds < 10000) {
      Thread.Sleep(120);
      foreach (var w in Windows()) if (before.Add(w)) { Home(w); if (!raised || GetForegroundWindow() == front) SetForegroundWindow(w); raised = true; }
      var now = GetForegroundWindow(); // lief das Programm schon, kommt sein altes Fenster nach vorn
      if (!raised && now != front && now != IntPtr.Zero && t.ElapsedMilliseconds < 2500) { Home(now); raised = true; }
    }
    return 0; }

  static int Main(string[] a) {
    SetProcessDPIAware();
    if (a.Length > 1 && a[0] == "keys") { var c = new List<int>(); for (int i = 1; i < a.Length; i++) c.Add(int.Parse(a[i])); return Keys(c) ? 0 : 3; }
    if (a.Length == 1 && a[0] == "lock") return LockWorkStation() ? 0 : 3;
    if (a.Length == 2 && a[0] == "open") return Open(a[1]);
    return 1; }
}
