# Builds dist\Max Proxy.exe: one file with Node.js inside (Node single executable application).
#  1. Draws the app icon (dist\icon.ico).
#  2. Copies node.exe and swaps its icon for ours (Windows resource API, no extra tools).
#  3. node --build-sea puts server.js + ui.html into that copy.
#  4. Marks the exe as a windowed program, so no black console window appears.
# Needs: Windows PowerShell 5.1 and Node.js 25.5+ (for --build-sea). Run: powershell -ExecutionPolicy Bypass -File build-exe.ps1
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dist = Join-Path $root 'dist'
$work = Join-Path $dist 'work'
New-Item -ItemType Directory -Force $work | Out-Null

# ---------- 1. Icon ----------
Add-Type -AssemblyName System.Drawing
function New-IconPng([int]$s) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $r = [single]($s * 0.22)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $w = [single]($s - 1)
  $path.AddArc(0, 0, 2*$r, 2*$r, 180, 90); $path.AddArc($w - 2*$r, 0, 2*$r, 2*$r, 270, 90)
  $path.AddArc($w - 2*$r, $w - 2*$r, 2*$r, 2*$r, 0, 90); $path.AddArc(0, $w - 2*$r, 2*$r, 2*$r, 90, 90); $path.CloseFigure()
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.PointF]::new(0,0)), ([System.Drawing.PointF]::new($s,$s)), ([System.Drawing.Color]::FromArgb(6,182,212)), ([System.Drawing.Color]::FromArgb(99,102,241))
  $g.FillPath($brush, $path)
  $font = New-Object System.Drawing.Font 'Segoe UI', ([single]($s * 0.62)), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'
  $g.DrawString('P', $font, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 0, ([single]($s * 0.03)), $s, $s), $fmt)
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  return ,$ms.ToArray()
}
$sizes = 16, 24, 32, 48, 64, 128, 256
$pngs = @($sizes | ForEach-Object { ,(New-IconPng $_) })

# ICO file (for the repo / shortcuts) and the RT_GROUP_ICON block for the exe.
$ico = New-Object System.IO.MemoryStream; $bw = New-Object System.IO.BinaryWriter $ico
$grp = New-Object System.IO.MemoryStream; $gw = New-Object System.IO.BinaryWriter $grp
foreach ($w in @($bw, $gw)) { $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count) }
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $d = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
  foreach ($w in @($bw, $gw)) { $w.Write([byte]$d); $w.Write([byte]$d); $w.Write([byte]0); $w.Write([byte]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length) }
  $bw.Write([uint32]$offset); $offset += $pngs[$i].Length
  $gw.Write([uint16]($i + 1))
}
foreach ($p in $pngs) { $bw.Write($p) }
[System.IO.File]::WriteAllBytes((Join-Path $dist 'icon.ico'), $ico.ToArray())

# ---------- 2. node.exe with our icon ----------
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class MaxRes {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr LoadLibraryEx(string f, IntPtr h, uint flags);
  [DllImport("kernel32.dll")] static extern bool FreeLibrary(IntPtr h);
  delegate bool NameCb(IntPtr m, IntPtr t, IntPtr n, IntPtr l);
  delegate bool LangCb(IntPtr m, IntPtr t, IntPtr n, ushort lang, IntPtr l);
  [DllImport("kernel32.dll")] static extern bool EnumResourceNames(IntPtr m, IntPtr t, NameCb cb, IntPtr l);
  [DllImport("kernel32.dll")] static extern bool EnumResourceLanguages(IntPtr m, IntPtr t, IntPtr n, LangCb cb, IntPtr l);
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr BeginUpdateResource(string f, bool del);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateResource(IntPtr h, IntPtr t, IntPtr n, ushort lang, byte[] d, uint size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool EndUpdateResource(IntPtr h, bool discard);
  class Item { public long Type; public string Str; public long Id; public ushort Lang; }
  static IntPtr Name(Item i) { return i.Str != null ? Marshal.StringToHGlobalUni(i.Str) : (IntPtr)i.Id; }
  // Replaces every icon of the file with the given group (icons numbered 1..n).
  public static void SetIcon(string file, byte[] group, byte[][] icons) {
    var old = new List<Item>();
    IntPtr m = LoadLibraryEx(file, IntPtr.Zero, 2);
    if (m == IntPtr.Zero) throw new Exception("LoadLibraryEx " + Marshal.GetLastWin32Error());
    foreach (long type in new long[] { 14, 3 }) {
      EnumResourceNames(m, (IntPtr)type, (mod, t, n, l) => {
        bool isId = ((ulong)n.ToInt64() >> 16) == 0;
        string s = isId ? null : Marshal.PtrToStringUni(n);
        long id = isId ? n.ToInt64() : 0;
        EnumResourceLanguages(mod, t, n, (mm, tt, nn, lang, ll) => { old.Add(new Item { Type = type, Str = s, Id = id, Lang = lang }); return true; }, IntPtr.Zero);
        return true;
      }, IntPtr.Zero);
    }
    FreeLibrary(m);
    IntPtr h = BeginUpdateResource(file, false);
    if (h == IntPtr.Zero) throw new Exception("BeginUpdateResource " + Marshal.GetLastWin32Error());
    foreach (var i in old) UpdateResource(h, (IntPtr)i.Type, Name(i), i.Lang, null, 0);
    for (int k = 0; k < icons.Length; k++)
      if (!UpdateResource(h, (IntPtr)3, (IntPtr)(k + 1), 1033, icons[k], (uint)icons[k].Length)) throw new Exception("icon " + Marshal.GetLastWin32Error());
    if (!UpdateResource(h, (IntPtr)14, (IntPtr)1, 1033, group, (uint)group.Length)) throw new Exception("group " + Marshal.GetLastWin32Error());
    if (!EndUpdateResource(h, false)) throw new Exception("EndUpdateResource " + Marshal.GetLastWin32Error());
  }
}
'@
$node = (Get-Command node).Source
$base = Join-Path $work 'node-maxproxy.exe'
Copy-Item $node $base -Force
[MaxRes]::SetIcon($base, $grp.ToArray(), [byte[][]]$pngs)

# ---------- 3. Single executable ----------
$exe = Join-Path $dist 'Max Proxy.exe'
$cfg = @{
  main = (Join-Path $root 'server.js'); output = $exe; executable = $base
  disableExperimentalSEAWarning = $true; useSnapshot = $false; useCodeCache = $false
  assets = @{ 'ui.html' = (Join-Path $root 'ui.html') }
} | ConvertTo-Json
$cfgFile = Join-Path $work 'sea-config.json'
[System.IO.File]::WriteAllText($cfgFile, $cfg, (New-Object System.Text.UTF8Encoding $false))
& $node --build-sea $cfgFile
if ($LASTEXITCODE -ne 0) { throw "node --build-sea failed ($LASTEXITCODE)" }

# ---------- 4. Windowed program (no console) ----------
$bytes = [System.IO.File]::ReadAllBytes($exe)
$pe = [BitConverter]::ToInt32($bytes, 0x3C)
$sub = $pe + 4 + 20 + 68
$bytes[$sub] = 2; $bytes[$sub + 1] = 0
[System.IO.File]::WriteAllBytes($exe, $bytes)

Remove-Item $work -Recurse -Force

# ---------- 5. latest.json (admin page > Max Proxy > "Phat hanh nhanh tu GitHub" reads it) ----------
$ver = [regex]::Match((Get-Content (Join-Path $root 'server.js') -Raw), 'const VERSION = "([0-9.]+)"').Groups[1].Value
$latest = [ordered]@{
  'win-x64' = [ordered]@{
    version = $ver
    url = "https://github.com/alltoolsmax/Max-Proxy/releases/download/v$ver/Max-Proxy.exe"
    sha256 = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower()
    size = (Get-Item $exe).Length
  }
} | ConvertTo-Json
[System.IO.File]::WriteAllText((Join-Path $dist 'latest.json'), $latest, (New-Object System.Text.UTF8Encoding $false))
"Built: $exe v$ver ($([math]::Round((Get-Item $exe).Length / 1MB)) MB) + dist\latest.json"
