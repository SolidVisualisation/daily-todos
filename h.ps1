param($cmd,$a,$b,$c,$d)
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @'
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public class U{
public struct R{public int l,t,r,b;} public struct P{public int x,y;}
public delegate bool E(IntPtr h,IntPtr l);
[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")]public static extern bool EnumWindows(E e,IntPtr l);
[DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);
[DllImport("user32.dll")]public static extern int GetWindowLong(IntPtr h,int i);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetClassName(IntPtr h,StringBuilder s,int n);
[DllImport("user32.dll")]public static extern IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")]public static extern IntPtr GetAncestor(IntPtr h,uint f);
[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")]public static extern void mouse_event(uint f,int x,int y,uint d,IntPtr e);
[DllImport("user32.dll")]public static extern void keybd_event(byte v,byte s,uint f,IntPtr e);
[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int n);
public static void Min(){EnumWindows((h,l)=>{var t=T(h);if(IsWindowVisible(h)&&(t.EndsWith("ConsoleWindowClass")||t.EndsWith("CASCADIA_HOSTING_WINDOW_CLASS")))ShowWindow(h,6);return true;},IntPtr.Zero);}
public static string T(IntPtr h){var s=new StringBuilder(200);GetWindowText(h,s,200);var c=new StringBuilder(200);GetClassName(h,c,200);return s+"|"+c;}
public static List<string> All(){var o=new List<string>();EnumWindows((h,l)=>{if(IsWindowVisible(h)){R r;GetWindowRect(h,out r);o.Add(T(h)+"|"+r.l+","+r.t+","+(r.r-r.l)+","+(r.b-r.t)+"|"+((GetWindowLong(h,-20)&8)!=0?"topmost":""));}return true;},IntPtr.Zero);return o;}
public static string At(int x,int y){P p;p.x=x;p.y=y;return T(GetAncestor(WindowFromPoint(p),2));}
}
'@
[void][U]::SetProcessDPIAware()
$c="$c".Replace('m','-')
switch($cmd){
 'shot'{$s=[Windows.Forms.SystemInformation]::VirtualScreen;$m=New-Object Drawing.Bitmap $s.Width,$s.Height;$g=[Drawing.Graphics]::FromImage($m);$g.CopyFromScreen($s.Location,[Drawing.Point]::Empty,$s.Size);$m.Save($a)}
 'min'{[U]::Min()}
 'wins'{[U]::All()}
 'at'{[U]::At($a,$b)}
 'click'{[void][U]::SetCursorPos($a,$b);sleep -m 200;[U]::mouse_event(2,0,0,0,0);sleep -m 60;[U]::mouse_event(4,0,0,0,0)}
 'rclick'{[void][U]::SetCursorPos($a,$b);sleep -m 200;[U]::mouse_event(8,0,0,0,0);sleep -m 60;[U]::mouse_event(16,0,0,0,0)}
 'drag'{[void][U]::SetCursorPos($a,$b);sleep -m 300;[U]::mouse_event(2,0,0,0,0);sleep -m 500;1..10|%{[void][U]::SetCursorPos([int]$a+([int]$c)*$_/10,[int]$b+([int]$d)*$_/10);sleep -m 50};sleep -m 200;[U]::mouse_event(4,0,0,0,0)}
 'desktop'{(New-Object -ComObject Shell.Application).ToggleDesktop()}
 'wind'{[U]::keybd_event(0x5B,0,0,0);[U]::keybd_event(0x44,0,0,0);[U]::keybd_event(0x44,0,2,0);[U]::keybd_event(0x5B,0,2,0)}
 'type'{[Windows.Forms.SendKeys]::SendWait($a)}
}
