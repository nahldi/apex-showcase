                                                                                     
                                                                                      
                                                                                  
                                                                                   
                                         
  
                                                                              
                                                                                  
                                                                                  
                                                                                    
                                                                                    
                                         
  
                                                                                   
                                                                                     
                                       

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeApexTransientOwnershipManifest } from './apexOwnedStateHygiene.js';

export interface EmbedFindResult { ok: boolean; hwnd?: string; title?: string; error?: string }
export interface EmbedReparentResult { ok: boolean; style?: number; exstyle?: number; error?: string }
export interface EmbedSimpleResult { ok: boolean; alive?: boolean; error?: string }

   
                                                                                   
                                                                                  
                                                                                  
                                                                                  
                                          
   
export interface EmbedWindowState {
  ok: boolean;
  alive?: boolean;
  visible?: boolean;
  minimized?: boolean;
  w?: number;
  h?: number;
  error?: string;
}

   
                                                                                     
                                                                                     
  
                                                                                    
                                                                                   
                                                                                     
                                                                                 
                                                  
  
                                                                                  
                                                                             
                                                                             
                                                                                
                                                                              
   
export function isSelfExecutable(target: string): boolean {
  const raw = String(target || '').trim();
  if (!raw) return false;
  const identity = (value: string): { resolved: string; fileId: string } | null => {
    try {
      const absolute = path.resolve(value);
      let resolved = absolute;
      try { resolved = fs.realpathSync.native(absolute); } catch {}
      let fileId = '';
      try {
        const stat = fs.statSync(resolved, { bigint: true });
        if (stat.ino > 0n) fileId = `${stat.dev}:${stat.ino}`;
      } catch {}
      return {
        resolved: process.platform === 'win32' ? resolved.toLowerCase() : resolved,
        fileId,
      };
    } catch {
      return null;
    }
  };
  const wanted = identity(raw);
  if (!wanted) return false;
  const selves = [process.execPath, process.argv[0]].filter((p): p is string => typeof p === 'string' && !!p);
  return selves.some((self) => {
    const candidate = identity(self);
    return !!candidate && (
      candidate.resolved === wanted.resolved ||
      (!!candidate.fileId && candidate.fileId === wanted.fileId)
    );
  });
}

/** B11. The one refusal                                                             */
export const SELF_EMBED_REFUSAL =
  'cannot embed self: embedding Apex inside Apex would start a second instance with its own tokens and sessions outside the single-instance lock';

   
                                                                                    
                                                                             
   
export function selfEmbedRefusal(target: string): string | null {
  return isSelfExecutable(target) ? SELF_EMBED_REFUSAL : null;
}

                                                                               
                                                                                      
                                                                                   
                                                                                   
const HELPER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -ReferencedAssemblies 'System.Drawing' @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class ApexEmbed {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr SetParent(IntPtr hWndChild, IntPtr hWndNewParent);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int X, int Y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumWindowsProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", SetLastError=true)] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr hWnd);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool ScreenToClient(IntPtr hWnd, ref POINT p);
  [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  // Agent-control input surface (see+CONTROL): real synthesized mouse/keyboard into the
  // embedded guest, scoped to the embed region by coordinates computed in main.ts.
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint data, IntPtr extra);
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint n, INPUT[] inputs, int cb);
  // PrintWindow with PW_RENDERFULLCONTENT (2) renders a window's pixels to a DC even
  // when it's a child / partially occluded — so the agent SEE path captures EXACTLY the
  // embedded guest (incl. Chromium/Electron content), at true resolution, regardless of
  // z-order. Far more robust than cropping a desktop capture.
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);
  public struct RECT { public int left, top, right, bottom; }
  public struct POINT { public int x, y; }
  [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint idThread, ref GUITHREADINFO gti);
  [StructLayout(LayoutKind.Sequential)] public struct GUITHREADINFO { public int cbSize; public uint flags; public IntPtr hwndActive; public IntPtr hwndFocus; public IntPtr hwndCapture; public IntPtr hwndMenuOwner; public IntPtr hwndMoveSize; public IntPtr hwndCaret; public RECT rcCaret; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtra; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT2 { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtra; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT2 mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  static uint _pid; static List<IntPtr> _hits;
  static bool Collect(IntPtr h, IntPtr l) {
    uint p; GetWindowThreadProcessId(h, out p);
    if (p == _pid && IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero) { _hits.Add(h); }
    return true;
  }
  public static IntPtr FindByPid(uint targetPid) {
    _pid = targetPid; _hits = new List<IntPtr>();
    EnumWindows(Collect, IntPtr.Zero);
    IntPtr best = IntPtr.Zero; int bestArea = -1;
    foreach (IntPtr h in _hits) {
      if (GetWindowTextLength(h) <= 0) continue;
      RECT r; if (!GetClientRect(h, out r)) continue;
      int area = (r.right - r.left) * (r.bottom - r.top);
      if (area > bestArea) { bestArea = area; best = h; }
    }
    if (best == IntPtr.Zero && _hits.Count > 0) best = _hits[0];
    return best;
  }
  public static string TitleOf(IntPtr h) {
    int n = GetWindowTextLength(h); if (n <= 0) return "";
    StringBuilder sb = new StringBuilder(n + 1); GetWindowText(h, sb, sb.Capacity); return sb.ToString();
  }
  // Find a top-level (no owner), visible window whose title CONTAINS a substring,
  // case-insensitive. Needed for apps whose launcher process spawns the REAL window
  // under a different pid (e.g. Roblox Studio: RobloxStudioLauncherBeta launches
  // RobloxStudioBeta), so FindByPid on the spawned pid misses the actual window.
  // Picks the largest matching window (the main editor, not a splash/tooltip).
  static string _needle;
  static bool CollectByTitle(IntPtr h, IntPtr l) {
    if (IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero) {
      string t = TitleOf(h);
      if (t.Length > 0 && t.ToLowerInvariant().Contains(_needle)) { _hits.Add(h); }
    }
    return true;
  }
  public static IntPtr FindByTitle(string needle) {
    _needle = (needle == null ? "" : needle).ToLowerInvariant();
    _hits = new List<IntPtr>();
    if (_needle.Length == 0) return IntPtr.Zero;
    EnumWindows(CollectByTitle, IntPtr.Zero);
    IntPtr best = IntPtr.Zero; int bestArea = -1;
    foreach (IntPtr h in _hits) {
      RECT r; if (!GetClientRect(h, out r)) continue;
      int area = (r.right - r.left) * (r.bottom - r.top);
      if (area > bestArea) { bestArea = area; best = h; }
    }
    if (best == IntPtr.Zero && _hits.Count > 0) best = _hits[0];
    return best;
  }
  // Find an embedded Chromium/Electron guest's render-widget child window — that's the
  // HWND that actually consumes keyboard input. EnumChildWindows recurses all descendants.
  static IntPtr _widget;
  static bool WidgetCb(IntPtr h, IntPtr l) {
    StringBuilder sb = new StringBuilder(96); GetClassName(h, sb, 96);
    string cn = sb.ToString();
    if (cn == "Chrome_RenderWidgetHostHWND") { _widget = h; return false; }
    return true;
  }
  public static IntPtr FindRenderWidget(IntPtr top) {
    _widget = IntPtr.Zero;
    EnumChildWindows(top, WidgetCb, IntPtr.Zero);
    return _widget;
  }
  // Give keyboard focus to a reparented cross-process child. SCOPED AttachThreadInput
  // (attach -> SetFocus -> detach) — never left attached for the lifetime, which would
  // share input/key state across the two UI threads and cause focus coupling/key-state
  // resets. We attach our (helper) thread AND the host UI thread to the guest's UI
  // thread just for the focus call, bring the child to top, set focus, then detach.
  public static void FocusChild(IntPtr child, IntPtr parent) {
    uint cp; uint ct = GetWindowThreadProcessId(child, out cp);
    if (ct == 0) return;
    uint me = GetCurrentThreadId();
    uint pp; uint pt = GetWindowThreadProcessId(parent, out pp);
    bool a1 = (ct != me) && AttachThreadInput(me, ct, true);
    bool a2 = (pt != 0 && pt != ct) && AttachThreadInput(pt, ct, true);
    BringWindowToTop(child);
    SetFocus(child);
    if (a2) AttachThreadInput(pt, ct, false);
    if (a1) AttachThreadInput(me, ct, false);
  }
  // Robustly raise a window to the foreground, bypassing Windows' foreground lock via
  // the standard AttachThreadInput-to-the-current-foreground-thread trick. Required so a
  // synthesized screen-coordinate click actually lands on the embedded guest (which is
  // z-top WITHIN Apex) rather than whatever other app currently covers the Apex window.
  public static void ForceForeground(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero) return;
    IntPtr fg = GetForegroundWindow();
    uint fgpid; uint fgt = GetWindowThreadProcessId(fg, out fgpid);
    uint me = GetCurrentThreadId();
    bool at = (fgt != 0 && fgt != me) && AttachThreadInput(me, fgt, true);
    SetWindowPos(hwnd, IntPtr.Zero, 0,0,0,0, 0x0013); // HWND_TOP, NOSIZE|NOMOVE|NOACTIVATE
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
    if (at) AttachThreadInput(me, fgt, false);
  }
  // Real mouse click at GUEST-WINDOW-RELATIVE coords (x,y measured from the guest
  // window's top-left — the SAME origin as the Capture image the agent sees, so a click
  // at the pixel the agent saw lands there). We resolve to a screen point via the guest's
  // live GetWindowRect, foreground the host so the z-top guest child receives the click,
  // then SAVE & RESTORE the real cursor so the operator's pointer doesn't visibly jump.
  public static bool ClickAt(IntPtr child, IntPtr parent, int x, int y, int button, bool dbl) {
    RECT r; if (!GetWindowRect(child, out r)) return false;
    int sx = r.left + x, sy = r.top + y;
    POINT old; GetCursorPos(out old);
    if (parent != IntPtr.Zero) ForceForeground(parent);
    SetCursorPos(sx, sy);
    uint d = button == 2 ? 0x0008u : (button == 3 ? 0x0020u : 0x0002u); // R/M/L down
    uint u = button == 2 ? 0x0010u : (button == 3 ? 0x0040u : 0x0004u); // R/M/L up
    mouse_event(d, 0, 0, 0, IntPtr.Zero); mouse_event(u, 0, 0, 0, IntPtr.Zero);
    if (dbl) { mouse_event(d, 0, 0, 0, IntPtr.Zero); mouse_event(u, 0, 0, 0, IntPtr.Zero); }
    SetCursorPos(old.x, old.y);
    return true;
  }
  // Capture the guest window's pixels to a PNG file via PrintWindow (works for a
  // reparented child + Chromium content). Returns "w,h" on success, "" on failure.
  public static string Capture(IntPtr h, string pathOut) {
    RECT r; if (!GetWindowRect(h, out r)) return "";
    int w = r.right - r.left, ht = r.bottom - r.top;
    if (w <= 0 || ht <= 0) return "";
    using (var bmp = new System.Drawing.Bitmap(w, ht)) {
      using (var g = System.Drawing.Graphics.FromImage(bmp)) {
        IntPtr hdc = g.GetHdc();
        PrintWindow(h, hdc, 2); // PW_RENDERFULLCONTENT
        g.ReleaseHdc(hdc);
      }
      bmp.Save(pathOut, System.Drawing.Imaging.ImageFormat.Png);
    }
    return w.ToString() + "," + ht.ToString();
  }
  static void TypeUnicode(string s) {
    foreach (char c in s) {
      INPUT[] a = new INPUT[2];
      a[0].type = 1; a[0].u.ki.wScan = (ushort)c; a[0].u.ki.dwFlags = 0x0004;          // UNICODE down
      a[1].type = 1; a[1].u.ki.wScan = (ushort)c; a[1].u.ki.dwFlags = 0x0006;          // UNICODE up
      SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
    }
  }
  // Route keyboard input to the embedded guest by POSTING messages straight to its
  // render-widget HWND. This is process-independent: the bridge runs in a THIRD process
  // (powershell), so it can't use SetFocus/SendInput (those only affect the caller's own
  // input-attached thread group, and SendInput targets the OS foreground = the host).
  // PostMessage delivers to the target window's message queue regardless of focus, and
  // Chromium's Chrome_RenderWidgetHostHWND consumes WM_CHAR / WM_KEYDOWN. A click has
  // already focused the right DOM element, so posted chars land in it.
  static IntPtr InputTarget(IntPtr child) {
    IntPtr w = FindRenderWidget(child);
    return w != IntPtr.Zero ? w : child;
  }
  public static void TypeIntoChild(IntPtr child, IntPtr parent, string text) {
    IntPtr t = InputTarget(child);
    foreach (char c in text) {
      PostMessage(t, 0x0102, (IntPtr)c, IntPtr.Zero); // WM_CHAR
    }
  }
  // lParam repeat/scan bits are 0x0001 (1 repeat) — enough for Chromium to act on it.
  public static void KeyIntoChild(IntPtr child, IntPtr parent, byte vk, bool ctrl, bool shift, bool alt) {
    IntPtr t = InputTarget(child);
    if (ctrl) PostMessage(t, 0x0100, (IntPtr)0x11, (IntPtr)0x001D0001);
    if (shift) PostMessage(t, 0x0100, (IntPtr)0x10, (IntPtr)0x002A0001);
    if (alt) PostMessage(t, 0x0104, (IntPtr)0x12, (IntPtr)0x20380001); // WM_SYSKEYDOWN
    PostMessage(t, 0x0100, (IntPtr)vk, (IntPtr)0x0001);                 // WM_KEYDOWN
    // Control/edit keys that are also characters need a WM_CHAR to take effect.
    if (vk == 0x08) PostMessage(t, 0x0102, (IntPtr)0x08, (IntPtr)0x0001); // Backspace
    else if (vk == 0x0D) PostMessage(t, 0x0102, (IntPtr)0x0D, (IntPtr)0x0001); // Enter
    else if (vk == 0x09) PostMessage(t, 0x0102, (IntPtr)0x09, (IntPtr)0x0001); // Tab
    PostMessage(t, 0x0101, (IntPtr)vk, (IntPtr)0xC0000001);             // WM_KEYUP
    if (alt) PostMessage(t, 0x0105, (IntPtr)0x12, (IntPtr)0xE0380001);  // WM_SYSKEYUP
    if (shift) PostMessage(t, 0x0101, (IntPtr)0x10, (IntPtr)0xC02A0001);
    if (ctrl) PostMessage(t, 0x0101, (IntPtr)0x11, (IntPtr)0xC01D0001);
  }
}
"@
function Esc([string]$s) { if ($null -eq $s) { return "" }; return ($s -replace '\\','\\\\' -replace '"','\"' -replace '[\r\n\t]',' ') }
# Make THIS helper per-monitor DPI aware (v2 = (IntPtr)-4) so GetWindowRect /
# MoveWindow / SetWindowPos speak TRUE physical pixels — matching the Electron host
# (which is per-monitor DPI aware) and the renderer's getBoundingClientRect * dpr.
# Without this, a DPI-unaware helper gets its coordinates virtualized: MoveWindow(w*dpr)
# is then scaled UP again by the system, so the embedded child renders dpr-times too
# big (overflowing its pane). Wrapped in try for older Windows (<10 1703).
try { [ApexEmbed]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch {}
[Console]::Out.WriteLine('READY'); [Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if ($line -eq '') { continue }
  $sp = $line.Split(' ')
  $cmd = $sp[0]
  try {
    if ($cmd -eq 'find') {
      $tpid = [uint32]$sp[1]
      $h = [ApexEmbed]::FindByPid($tpid)
      $t = Esc([ApexEmbed]::TitleOf($h))
      [Console]::Out.WriteLine('{"ok":true,"hwnd":' + $h.ToInt64() + ',"title":"' + $t + '"}')
    } elseif ($cmd -eq 'findtitle') {
      # findtitle <base64utf8 substring> [minW] [minH]
      # base64 so the substring may contain spaces. Optional minW/minH: reject a
      # match whose CLIENT area is smaller than that (a splash / launcher / loading
      # window), so the poller keeps waiting for the REAL editor window instead of
      # grabbing a transient small window that vanishes (the Roblox Studio pop-out).
      # FindByTitle already returns the LARGEST title match, so once the big editor
      # exists it wins; the size gate only matters while ONLY a small window exists.
      $needle = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($sp[1]))
      $minW = if ($sp.Length -ge 3) { [int]$sp[2] } else { 0 }
      $minH = if ($sp.Length -ge 4) { [int]$sp[3] } else { 0 }
      $h = [ApexEmbed]::FindByTitle($needle)
      $cw = 0; $ch = 0
      if ($h -ne [IntPtr]::Zero) {
        $rr = New-Object ApexEmbed+RECT
        if ([ApexEmbed]::GetClientRect($h, [ref]$rr)) { $cw = $rr.right - $rr.left; $ch = $rr.bottom - $rr.top }
      }
      if (($h -eq [IntPtr]::Zero) -or ($minW -gt 0 -and $cw -lt $minW) -or ($minH -gt 0 -and $ch -lt $minH)) {
        # No match, or the only match is too small to be the editor (still loading).
        [Console]::Out.WriteLine('{"ok":false,"hwnd":0,"w":' + $cw + ',"h":' + $ch + ',"error":"no qualifying window yet"}')
      } else {
        $t = Esc([ApexEmbed]::TitleOf($h))
        [Console]::Out.WriteLine('{"ok":true,"hwnd":' + $h.ToInt64() + ',"title":"' + $t + '","w":' + $cw + ',"h":' + $ch + '}')
      }
    } elseif ($cmd -eq 'reparent') {
      $child = [IntPtr][int64]$sp[1]; $parent = [IntPtr][int64]$sp[2]
      $s = [int][ApexEmbed]::GetWindowLong($child, -16)
      $ex = [int][ApexEmbed]::GetWindowLong($child, -20)
      # strip caption/thickframe/border/dlgframe; set WS_CHILD (0x40000000) +
      # WS_CLIPSIBLINGS (0x04000000) so the guest clips against the host's sibling HWNDs;
      # clear WS_POPUP (sign bit).
      $strip = 12582912 -bor 262144 -bor 8388608 -bor 4194304
      $ns = (($s -band (-bnot $strip)) -bor 1073741824 -bor 67108864) -band 2147483647
      [ApexEmbed]::SetWindowLong($child, -16, $ns) | Out-Null
      [ApexEmbed]::SetParent($child, $parent) | Out-Null
      # HWND_TOP (insertAfter=0, NOZORDER dropped) so the guest sits ABOVE the host's
      # Chromium render-widget sibling HWNDs — otherwise real mouse clicks hit Chromium,
      # not the guest (the #1 cause of "can't click it"). NOACTIVATE avoids a focus war.
      # flags = NOSIZE|NOMOVE|NOACTIVATE|FRAMECHANGED|SHOWWINDOW = 0x73.
      [ApexEmbed]::SetWindowPos($child, [IntPtr]::Zero, 0,0,0,0, 0x0073) | Out-Null
      # DO NOT FocusChild here. Stealing keyboard focus to the freshly-embedded guest
      # blurs the HOST's web contents, so the operator can no longer type in the host
      # chat ("i couldnt chat with you / it wouldnt click into ur chat"). Embedding must
      # leave the host usable. The guest gets focus only on explicit request (the
      # EmbedHost "Focus" button -> 'focus' cmd) or when the operator clicks into it.
      [Console]::Out.WriteLine('{"ok":true,"style":' + $s + ',"exstyle":' + $ex + '}')
    } elseif ($cmd -eq 'move') {
      $h = [IntPtr][int64]$sp[1]
      # SetWindowPos with HWND_TOP + NOACTIVATE (0x10): move/size AND re-assert the guest
      # above the host's Chromium HWNDs on every bounds-follow, without stealing activation.
      [ApexEmbed]::SetWindowPos($h, [IntPtr]::Zero, [int]$sp[2], [int]$sp[3], [int]$sp[4], [int]$sp[5], 0x10) | Out-Null
      [Console]::Out.WriteLine('{"ok":true}')
    } elseif ($cmd -eq 'pin') {
      # Watchdog: a guest Electron app re-asserts its OWN bounds (restoring saved window
      # state, custom title-bar drag, maximize logic), yanking it partly out of our pane
      # ("popping out"). Re-pin: if it escaped our parent, re-child it; if its rect drifted
      # from the tracked rect, snap it back. NOACTIVATE so the snap never causes a focus war.
      $child = [IntPtr][int64]$sp[1]; $parent = [IntPtr][int64]$sp[2]
      $x=[int]$sp[3]; $y=[int]$sp[4]; $w=[int]$sp[5]; $h=[int]$sp[6]
      if (-not [ApexEmbed]::IsWindow($child)) {
        [Console]::Out.WriteLine('{"ok":false,"error":"dead"}')
      } else {
        $didfix = $false
        if ([ApexEmbed]::GetParent($child) -ne $parent) {
          $s = [int][ApexEmbed]::GetWindowLong($child, -16)
          $strip = 12582912 -bor 262144 -bor 8388608 -bor 4194304
          $ns = (($s -band (-bnot $strip)) -bor 1073741824 -bor 67108864) -band 2147483647
          [ApexEmbed]::SetWindowLong($child, -16, $ns) | Out-Null
          [ApexEmbed]::SetParent($child, $parent) | Out-Null
          [ApexEmbed]::SetWindowPos($child, [IntPtr]::Zero, $x, $y, $w, $h, 0x10) | Out-Null
          $didfix = $true
        } else {
          $rr = New-Object ApexEmbed+RECT
          [void][ApexEmbed]::GetWindowRect($child, [ref]$rr)
          $pp = New-Object ApexEmbed+POINT
          $pp.x = $rr.left; $pp.y = $rr.top
          [void][ApexEmbed]::ScreenToClient($parent, [ref]$pp)
          $cw = $rr.right - $rr.left; $ch = $rr.bottom - $rr.top
          if (($pp.x -ne $x) -or ($pp.y -ne $y) -or ($cw -ne $w) -or ($ch -ne $h)) {
            [ApexEmbed]::SetWindowPos($child, [IntPtr]::Zero, $x, $y, $w, $h, 0x10) | Out-Null
            $didfix = $true
          }
        }
        [Console]::Out.WriteLine('{"ok":true,"fixed":' + ($didfix.ToString().ToLower()) + '}')
      }
    } elseif ($cmd -eq 'show') {
      $h = [IntPtr][int64]$sp[1]; [ApexEmbed]::ShowWindow($h, 5) | Out-Null; [Console]::Out.WriteLine('{"ok":true}')
    } elseif ($cmd -eq 'hide') {
      $h = [IntPtr][int64]$sp[1]; [ApexEmbed]::ShowWindow($h, 0) | Out-Null; [Console]::Out.WriteLine('{"ok":true}')
    } elseif ($cmd -eq 'restore') {
      $h = [IntPtr][int64]$sp[1]; $os = [int]$sp[2]
      [ApexEmbed]::SetWindowLong($h, -16, $os) | Out-Null
      [ApexEmbed]::SetParent($h, [IntPtr]::Zero) | Out-Null
      [ApexEmbed]::SetWindowPos($h, [IntPtr]::Zero, 0,0,0,0, 0x0037) | Out-Null
      [ApexEmbed]::ShowWindow($h, 5) | Out-Null
      [Console]::Out.WriteLine('{"ok":true}')
    } elseif ($cmd -eq 'foreground') {
      # Bring a window (the host) to the foreground so the embedded guest is on-screen
      # and capturable (the SEE path screen-captures the guest's region).
      $h = [IntPtr][int64]$sp[1]
      [ApexEmbed]::ForceForeground($h)
      [Console]::Out.WriteLine('{"ok":true}')
    } elseif ($cmd -eq 'rect') {
      # Guest window rect in TRUE physical px (helper is per-monitor DPI aware) — used to
      # crop a screen capture to exactly the embedded guest (the SEE path).
      $h = [IntPtr][int64]$sp[1]
      $rr = New-Object ApexEmbed+RECT
      [void][ApexEmbed]::GetWindowRect($h, [ref]$rr)
      [Console]::Out.WriteLine('{"ok":true,"left":' + $rr.left + ',"top":' + $rr.top + ',"w":' + ($rr.right-$rr.left) + ',"h":' + ($rr.bottom-$rr.top) + '}')
    } elseif ($cmd -eq 'alive') {
      $h = [IntPtr][int64]$sp[1]; $a = [ApexEmbed]::IsWindow($h)
      [Console]::Out.WriteLine('{"ok":true,"alive":' + ($a.ToString().ToLower()) + '}')
    } elseif ($cmd -eq 'state') {
      # B12: everything a caller needs to decide whether capturing this window or
      # sending it input is meaningful, in ONE round trip: the handle still names a
      # window, it is visible, it is not minimized, and it has a non-empty client area.
      $h = [IntPtr][int64]$sp[1]
      $a = [ApexEmbed]::IsWindow($h)
      if (-not $a) {
        [Console]::Out.WriteLine('{"ok":true,"alive":false,"visible":false,"minimized":false,"w":0,"h":0}')
      } else {
        $vis = [ApexEmbed]::IsWindowVisible($h)
        $min = [ApexEmbed]::IsIconic($h)
        $rr = New-Object ApexEmbed+RECT
        $cw = 0; $ch = 0
        if ([ApexEmbed]::GetClientRect($h, [ref]$rr)) { $cw = $rr.right - $rr.left; $ch = $rr.bottom - $rr.top }
        [Console]::Out.WriteLine('{"ok":true,"alive":true,"visible":' + ($vis.ToString().ToLower()) + ',"minimized":' + ($min.ToString().ToLower()) + ',"w":' + $cw + ',"h":' + $ch + '}')
      }
    } elseif ($cmd -eq 'focus') {
      $h = [IntPtr][int64]$sp[1]; $par = [IntPtr][int64]$sp[2]
      [ApexEmbed]::FocusChild($h, $par)
      [Console]::Out.WriteLine('{"ok":true}')
    } elseif ($cmd -eq 'click') {
      # click <child> <parent> <x> <y> <button> <dbl>  (x,y guest-window-relative)
      $child = [IntPtr][int64]$sp[1]; $parent = [IntPtr][int64]$sp[2]
      $ok = [ApexEmbed]::ClickAt($child, $parent, [int]$sp[3], [int]$sp[4], [int]$sp[5], ([int]$sp[6] -ne 0))
      [Console]::Out.WriteLine('{"ok":' + ($ok.ToString().ToLower()) + '}')
    } elseif ($cmd -eq 'typetext') {
      # typetext <child> <parent> <base64utf8>  (base64 so text can contain spaces/newlines)
      $child = [IntPtr][int64]$sp[1]; $parent = [IntPtr][int64]$sp[2]
      $txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($sp[3]))
      [ApexEmbed]::TypeIntoChild($child, $parent, $txt)
      [Console]::Out.WriteLine('{"ok":true}')
    } elseif ($cmd -eq 'vkey') {
      # vkey <child> <parent> <vk> <ctrl> <shift> <alt>
      $child = [IntPtr][int64]$sp[1]; $parent = [IntPtr][int64]$sp[2]
      [ApexEmbed]::KeyIntoChild($child, $parent, [byte][int]$sp[3], ([int]$sp[4] -ne 0), ([int]$sp[5] -ne 0), ([int]$sp[6] -ne 0))
      [Console]::Out.WriteLine('{"ok":true}')
    } elseif ($cmd -eq 'capture') {
      # capture <child> <base64path>
      $child = [IntPtr][int64]$sp[1]
      $cpath = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($sp[2]))
      $dim = [ApexEmbed]::Capture($child, $cpath)
      if ($dim -eq '') { [Console]::Out.WriteLine('{"ok":false,"error":"capture failed"}') }
      else { $wh = $dim.Split(','); [Console]::Out.WriteLine('{"ok":true,"w":' + $wh[0] + ',"h":' + $wh[1] + '}') }
    } else {
      [Console]::Out.WriteLine('{"ok":false,"error":"unknown command"}')
    }
  } catch {
    $em = Esc($_.Exception.Message)
    [Console]::Out.WriteLine('{"ok":false,"error":"' + $em + '"}')
  }
  [Console]::Out.Flush()
}
`;

interface Pending { resolve: (v: any) => void; timer: NodeJS.Timeout; settled: boolean }

const HELPER_START_TIMEOUT_MS = 10_000;
const HELPER_TREE_KILL_FALLBACK_MS = 2_000;

                                                                                  
                                                                                   
                                                                              
function killHelperProcessTree(child: ChildProcessWithoutNullStreams) {
  const fallback = () => { try { child.kill(); } catch {} };
  if (process.platform !== 'win32' || !child.pid) {
    fallback();
    return;
  }
  try {
    const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const finish = (ok: boolean, timedOut = false) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      timer = null;
      killer.removeListener('error', onError);
      killer.removeListener('exit', onExit);
      if (timedOut) { try { killer.kill(); } catch {} }
      if (!ok) fallback();
    };
    const onError = () => finish(false);
    const onExit = (code: number | null) => finish(code === 0);
    killer.once('error', onError);
    killer.once('exit', onExit);
    timer = setTimeout(() => finish(false, true), HELPER_TREE_KILL_FALLBACK_MS);
    timer.unref?.();
  } catch {
    fallback();
  }
}

export class WinEmbedBridge {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<boolean> | null = null;
  private finishStart: ((ok: boolean) => void) | null = null;
  private startTimer: NodeJS.Timeout | null = null;
  private queue: Pending[] = [];
  private scriptPath = '';
  private disposed = false;

  isWindows(): boolean { return process.platform === 'win32'; }

  private ensureScript(): string {
    if (this.scriptPath && fs.existsSync(this.scriptPath)) return this.scriptPath;
    const p = path.join(os.tmpdir(), `apex-embed-helper-${process.pid}-${crypto.randomBytes(4).toString('hex')}.ps1`);
    writeApexTransientOwnershipManifest(p, { kind: 'file' });
    fs.writeFileSync(p, HELPER_SCRIPT, 'utf8');
    this.scriptPath = p;
    return p;
  }

  async start(): Promise<boolean> {
    if (!this.isWindows() || this.disposed) return false;
    if (this.ready) return this.ready;
    let spawnedChild: ChildProcessWithoutNullStreams | null = null;
    const starting = new Promise<boolean>((resolve) => {
      try {
        const scriptPath = this.ensureScript();
        const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        }) as ChildProcessWithoutNullStreams;
        spawnedChild = child;
        this.child = child;
        let readyResolved = false;
        let buf = '';
        const finishReady = (ok: boolean) => {
          if (readyResolved) return;
          readyResolved = true;
          if (this.startTimer) clearTimeout(this.startTimer);
          this.startTimer = null;
          if (this.finishStart === finishReady) this.finishStart = null;
          resolve(ok);
        };
        this.finishStart = finishReady;
        this.startTimer = setTimeout(() => {
          if (this.child !== child) return finishReady(false);
          this.retireHelper(child, 'embed helper start timed out', true);
          finishReady(false);
        }, HELPER_START_TIMEOUT_MS);
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (d: string) => {
                                                                                    
                                                                                      
          if (this.child !== child) return;
          buf += d;
          let idx: number;
          while ((idx = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, idx).replace(/\r$/, '').trim();
            buf = buf.slice(idx + 1);
            if (!line) continue;
            if (!readyResolved && line === 'READY') { finishReady(true); continue; }
            if (line[0] !== '{') continue;                               
            const p = this.queue.shift();
            if (p) {
              try { this.settlePending(p, JSON.parse(line)); }
              catch { this.settlePending(p, { ok: false, error: 'bad response: ' + line.slice(0, 200) }); }
            }
          }
        });
        child.stderr.on('data', () => {                                           });
        child.on('exit', () => { this.retireHelper(child, 'embed helper exited', false); finishReady(false); });
        child.on('error', () => { this.retireHelper(child, 'embed helper exited', true); finishReady(false); });
      } catch {
        if (spawnedChild && this.child === spawnedChild) this.retireHelper(spawnedChild, 'embed helper failed to start', true);
        resolve(false);
      }
    });
    this.ready = starting;
    const ok = await starting;
    if (!ok && this.ready === starting) this.ready = null;
    return ok;
  }

  private settlePending(p: Pending, value: any) {
    if (p.settled) return;
    p.settled = true;
    clearTimeout(p.timer);
    try { p.resolve(value); } catch {}
  }

  private failPending(error: string) {
    const pending = this.queue.splice(0);
    for (const p of pending) this.settlePending(p, { ok: false, error });
  }

     
                                                                                   
                                                                                    
                                                                                    
                                                                                  
     
  private retireHelper(child: ChildProcessWithoutNullStreams, error: string, terminate: boolean) {
    if (this.child !== child) return;
    this.child = null;
    this.ready = null;
    this.finishStart?.(false);
    this.failPending(error);
    try { child.stdout.removeAllListeners('data'); } catch {}
    try { child.stderr.removeAllListeners('data'); } catch {}
    try { child.removeAllListeners('exit'); } catch {}
    try { child.removeAllListeners('error'); } catch {}
    if (terminate) {
      try { child.stdin.end(); } catch {}
      killHelperProcessTree(child);
      try { child.stdin.destroy(); } catch {}
      try { child.stdout.destroy(); } catch {}
      try { child.stderr.destroy(); } catch {}
    }
  }

  private async send(cmd: string, timeoutMs = 5000): Promise<any> {
    const started = await this.start();
    const child = this.child;
    if (!started || !child || !child.stdin.writable) return { ok: false, error: 'embed helper not running' };
    return new Promise((resolve) => {
      const entry: Pending = { resolve, timer: null as unknown as NodeJS.Timeout, settled: false };
      const timer = setTimeout(() => {
        if (entry.settled) return;
                                                                                  
                                                                                         
        this.retireHelper(child, 'embed helper reset after command timeout', true);
      }, timeoutMs);
      entry.timer = timer;
      this.queue.push(entry);
      try { child.stdin.write(cmd + '\n'); } catch (e) {
        this.retireHelper(child, 'write failed: ' + (e instanceof Error ? e.message : String(e)), true);
      }
    });
  }

                                                                                    
                                                                                    
                                                                                   
                                                                                    
                                                                                   
                  
  async findByPid(pid: number, timeoutMs = 9000, abort?: () => boolean): Promise<EmbedFindResult> {
    const ok = await this.start();
    if (!ok) return { ok: false, error: 'embed helper unavailable (Windows only)' };
    const deadline = Date.now() + timeoutMs;
    let last: EmbedFindResult = { ok: false, error: 'window not found' };
    while (Date.now() < deadline) {
      const r = await this.send(`find ${pid}`);
      if (r && r.ok && r.hwnd && String(r.hwnd) !== '0') return { ok: true, hwnd: String(r.hwnd), title: r.title || '' };
      last = { ok: false, error: (r && r.error) || 'window not found', title: r && r.title };
                                                                                   
                                                                                   
      if (abort && abort()) { last = { ok: false, error: 'process exited before a window appeared' }; break; }
      await new Promise((res) => setTimeout(res, 200));
    }
    return last;
  }

                                                                        
                                                                                 
                                                                                 
                                                                                   
                                                                                        
                                                                                       
                                                                                     
                                                                                         
                                                                                  
                                                                                    
                                                   
  async findByTitle(substr: string, timeoutMs = 40000, minW = 0, minH = 0): Promise<EmbedFindResult> {
    const ok = await this.start();
    if (!ok) return { ok: false, error: 'embed helper unavailable (Windows only)' };
    const b64 = Buffer.from(String(substr || ''), 'utf8').toString('base64');
    const sizeArgs = (minW > 0 || minH > 0) ? ` ${Math.max(0, minW | 0)} ${Math.max(0, minH | 0)}` : '';
    const deadline = Date.now() + timeoutMs;
    let last: EmbedFindResult = { ok: false, error: 'window not found' };
    let prevHwnd = '';
    while (Date.now() < deadline) {
      const r = await this.send(`findtitle ${b64}${sizeArgs}`);
      if (r && r.ok && r.hwnd && String(r.hwnd) !== '0') {
        const hwnd = String(r.hwnd);
                                                                                     
                                                                               
        if (hwnd === prevHwnd) {
          console.log(`[embed] findByTitle accepted "${r.title || substr}" hwnd=${hwnd} size=${r.w || '?'}x${r.h || '?'} (stable)`);
          return { ok: true, hwnd, title: r.title || '' };
        }
        prevHwnd = hwnd;
        last = { ok: true, hwnd, title: r.title || '' };
      } else {
        prevHwnd = '';
        last = { ok: false, error: (r && r.error) || 'window not found', title: r && r.title };
      }
      await new Promise((res) => setTimeout(res, 400));
    }
                                                                                        
                                                                                        
                                                                         
    if (last.ok && last.hwnd) {
      console.log(`[embed] findByTitle accepting last qualifying hwnd=${last.hwnd} (timeout, not 2-poll-stable)`);
      return last;
    }
    if (sizeArgs) {
      const r = await this.send(`findtitle ${b64}`);
      if (r && r.ok && r.hwnd && String(r.hwnd) !== '0') {
        console.log(`[embed] findByTitle FALLBACK (unfiltered) hwnd=${r.hwnd} size=${r.w || '?'}x${r.h || '?'}`);
        return { ok: true, hwnd: String(r.hwnd), title: r.title || '' };
      }
    }
    return last;
  }

  async reparent(childHwnd: string, parentHwnd: string): Promise<EmbedReparentResult> {
    return this.send(`reparent ${childHwnd} ${parentHwnd}`);
  }
  async move(hwnd: string, x: number, y: number, w: number, h: number): Promise<EmbedSimpleResult> {
    return this.send(`move ${hwnd} ${Math.round(x)} ${Math.round(y)} ${Math.max(0, Math.round(w))} ${Math.max(0, Math.round(h))}`);
  }
                                                                                     
                                                                                    
  async pin(hwnd: string, parentHwnd: string, x: number, y: number, w: number, h: number): Promise<EmbedSimpleResult & { fixed?: boolean }> {
    return this.send(`pin ${hwnd} ${parentHwnd} ${Math.round(x)} ${Math.round(y)} ${Math.max(0, Math.round(w))} ${Math.max(0, Math.round(h))}`);
  }
  async show(hwnd: string): Promise<EmbedSimpleResult> { return this.send(`show ${hwnd}`); }
  async hide(hwnd: string): Promise<EmbedSimpleResult> { return this.send(`hide ${hwnd}`); }
  async focus(hwnd: string, parentHwnd: string): Promise<EmbedSimpleResult> { return this.send(`focus ${hwnd} ${parentHwnd}`); }
                                                                        
  async state(hwnd: string): Promise<EmbedWindowState> {
    return this.send(`state ${hwnd}`) as Promise<EmbedWindowState>;
  }

     
                                                                  
    
                                                                               
                                                                                  
                                                                               
                                                                                
                                                                                  
                                                
    
                                                                                     
                                                                                    
                                                                              
     
  private async ensureUsable(hwnd: string, what: string): Promise<string | null> {
    let st: EmbedWindowState;
    try {
      st = await this.state(hwnd);
    } catch (error) {
      return `embed window state unavailable (cannot ${what}): ${error instanceof Error ? error.message : String(error)}`;
    }
    if (!st || st.ok !== true) {
      return `embed window state unavailable (cannot ${what})${st?.error ? `: ${st.error}` : ''}`;
    }
    if (st.alive === false) return `embed window is gone (cannot ${what})`;
    if (st.minimized === true) return `embed window is minimized (cannot ${what})`;
    if (st.visible === false) return `embed window is not visible (cannot ${what})`;
    if (typeof st.w === 'number' && typeof st.h === 'number' && (st.w <= 0 || st.h <= 0)) {
      return `embed window has no client area (cannot ${what})`;
    }
    return null;
  }

  // Agent SEE+CONTROL                                                              
  async click(hwnd: string, parentHwnd: string, x: number, y: number, button = 1, dbl = false): Promise<EmbedSimpleResult> {
    const bad = await this.ensureUsable(hwnd, 'click');
    if (bad) return { ok: false, error: bad };
    return this.send(`click ${hwnd} ${parentHwnd} ${Math.round(x)} ${Math.round(y)} ${button | 0} ${dbl ? 1 : 0}`);
  }
  async typeText(hwnd: string, parentHwnd: string, text: string): Promise<EmbedSimpleResult> {
    const bad = await this.ensureUsable(hwnd, 'type');
    if (bad) return { ok: false, error: bad };
    const b64 = Buffer.from(text, 'utf8').toString('base64');
    return this.send(`typetext ${hwnd} ${parentHwnd} ${b64}`);
  }
  async key(hwnd: string, parentHwnd: string, vk: number, ctrl = false, shift = false, alt = false): Promise<EmbedSimpleResult> {
    const bad = await this.ensureUsable(hwnd, 'send a key');
    if (bad) return { ok: false, error: bad };
    return this.send(`vkey ${hwnd} ${parentHwnd} ${vk | 0} ${ctrl ? 1 : 0} ${shift ? 1 : 0} ${alt ? 1 : 0}`);
  }
  async capture(hwnd: string, outPath: string): Promise<EmbedSimpleResult & { w?: number; h?: number }> {
    const bad = await this.ensureUsable(hwnd, 'capture');
    if (bad) return { ok: false, error: bad };
    const b64 = Buffer.from(outPath, 'utf8').toString('base64');
    return this.send(`capture ${hwnd} ${b64}`, 12000);
  }
  // Guest window rect                                                                  
  async rect(hwnd: string): Promise<EmbedSimpleResult & { left?: number; top?: number; w?: number; h?: number }> {
    return this.send(`rect ${hwnd}`);
  }
                                                                                        
  async foreground(hwnd: string): Promise<EmbedSimpleResult> { return this.send(`foreground ${hwnd}`); }
  async alive(hwnd: string): Promise<EmbedSimpleResult> { return this.send(`alive ${hwnd}`); }
  async restore(hwnd: string, origStyle: number): Promise<EmbedSimpleResult> {
    return this.send(`restore ${hwnd} ${origStyle | 0}`);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const child = this.child;
    if (child) {
      try { child.stdin.write('quit\n'); } catch {}
      this.retireHelper(child, 'embed bridge disposed', true);
    } else {
      this.ready = null;
      this.failPending('embed bridge disposed');
    }
    try { if (this.scriptPath && fs.existsSync(this.scriptPath)) fs.unlinkSync(this.scriptPath); } catch {}
  }
}

let bridge: WinEmbedBridge | null = null;
export function getEmbedBridge(): WinEmbedBridge {
  if (!bridge) bridge = new WinEmbedBridge();
  return bridge;
}
export function disposeEmbedBridge() {
  try { bridge?.dispose(); } catch {}
  bridge = null;
}
