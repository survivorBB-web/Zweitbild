# Stellt Auflösung, Skalierung und Platz des virtuellen Bildschirms ein (Windows-Funktionen, ohne Adminrechte). Was fehlt, bleibt.
param([int]$W, [int]$H, [int]$Scale, [string]$At) # At: "x,y"
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Disp {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct DD { public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Text;
    public int Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Id; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Key; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct DM {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Dev; public short Spec, Drv, Size, Extra; public int Fields, X, Y, Orient, Fixed;
    public short Color, Duplex, YRes, TT, Collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Form; public short LogPix;
    public int Bpp, W, H, DFlags, Hz, a, b, c, d, e, f, g, h; }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool EnumDisplayDevicesW(string dev, int i, ref DD d, int f);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int ChangeDisplaySettingsExW(string dev, ref DM m, IntPtr w, int f, IntPtr l);
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(int f, out int p, out int m);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(int f, ref int p, byte[] paths, ref int m, byte[] modes, IntPtr t);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(byte[] i);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(byte[] i);
  static string Find() {
    var d = new DD(); d.cb = Marshal.SizeOf(d);
    for (int i = 0; EnumDisplayDevicesW(null, i, ref d, 0); i++) if ((d.Flags & 1) != 0 && d.Text.Contains("Virtual Display Driver")) return d.Name;
    return null; }
  public static int Set(int w, int h, string at) {
    var name = Find(); if (name == null) return -99;
    var m = new DM(); m.Size = (short)Marshal.SizeOf(m); if (w > 0) { m.Fields = 0x180000; m.W = w; m.H = h; }
    if (!string.IsNullOrEmpty(at)) { var p = at.Split(','); m.Fields |= 0x20; m.X = int.Parse(p[0]); m.Y = int.Parse(p[1]); }
    return ChangeDisplaySettingsExW(name, ref m, IntPtr.Zero, 1, IntPtr.Zero); }
  static byte[] Info(int type, int size, byte[] paths, int at) {
    var b = new byte[size]; BitConverter.GetBytes(type).CopyTo(b, 0); BitConverter.GetBytes(size).CopyTo(b, 4); Array.Copy(paths, at, b, 8, 12); return b; }
  // Die Skalierung hat keine offizielle Funktion. Typ -3 (lesen) und -4 (setzen) nutzt die Windows-Einstellungs-App selbst.
  public static string Scale(int percent) {
    int[] steps = { 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500 };
    var name = Find(); int p, m; if (name == null || GetDisplayConfigBufferSizes(2, out p, out m) != 0) return "kein Bildschirm";
    var paths = new byte[p * 72]; if (QueryDisplayConfig(2, ref p, paths, ref m, new byte[m * 64], IntPtr.Zero) != 0) return "Abfrage";
    for (int i = 0; i < p; i++) {
      var n = Info(1, 84, paths, i * 72);
      if (DisplayConfigGetDeviceInfo(n) != 0 || System.Text.Encoding.Unicode.GetString(n, 20, 64).TrimEnd('\0') != name) continue;
      var g = Info(-3, 32, paths, i * 72); if (DisplayConfigGetDeviceInfo(g) != 0) return "lesen";
      int min = BitConverter.ToInt32(g, 20), max = BitConverter.ToInt32(g, 28); // Stufen relativ zur Empfehlung von Windows
      int rel = Array.IndexOf(steps, percent) + min; if (rel > max) rel = max;
      var s = Info(-4, 24, paths, i * 72); BitConverter.GetBytes(rel).CopyTo(s, 20);
      return DisplayConfigSetDeviceInfo(s) == 0 ? "" : "setzen"; }
    return "nicht gefunden"; }
}
'@
$code = [Disp]::Set($W, $H, $At)
if ($Scale) {
  Start-Sleep -Milliseconds 300
  $wrong = [Disp]::Scale($Scale)
  if ($wrong) { [Console]::Error.WriteLine("Skalierung: $wrong") }
}
exit $code
