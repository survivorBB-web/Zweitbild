# Stellt die Auflösung des virtuellen Bildschirms ein (Windows-Funktion ChangeDisplaySettingsEx, ohne Adminrechte).
param([int]$W, [int]$H)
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
  public static int Set(int w, int h) {
    var d = new DD(); d.cb = Marshal.SizeOf(d);
    for (int i = 0; EnumDisplayDevicesW(null, i, ref d, 0); i++) if ((d.Flags & 1) != 0 && d.Text.Contains("Virtual Display Driver")) {
      var m = new DM(); m.Size = (short)Marshal.SizeOf(m); m.Fields = 0x180000; m.W = w; m.H = h;
      return ChangeDisplaySettingsExW(d.Name, ref m, IntPtr.Zero, 1, IntPtr.Zero); }
    return -99; }
}
'@
exit [Disp]::Set($W, $H)
