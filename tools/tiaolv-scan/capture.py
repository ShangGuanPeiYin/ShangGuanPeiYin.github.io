"""Windows screen capture and input, restricted to the selected game client."""
import ctypes as ct
from ctypes import wintypes as wt
import os
from pathlib import Path
import time

from PIL import Image, ImageGrab


def init_windows():
    global user
    user = ct.WinDLL("user32", use_last_error=True)
    user.GetForegroundWindow.restype = wt.HWND
    user.WindowFromPoint.argtypes = [wt.POINT]
    user.WindowFromPoint.restype = wt.HWND
    user.GetAncestor.argtypes = [wt.HWND, wt.UINT]
    user.GetAncestor.restype = wt.HWND
    user.GetWindowTextW.argtypes = [wt.HWND, wt.LPWSTR, ct.c_int]
    user.GetClientRect.argtypes = [wt.HWND, ct.POINTER(wt.RECT)]
    user.ClientToScreen.argtypes = [wt.HWND, ct.POINTER(wt.POINT)]
    user.GetWindowThreadProcessId.argtypes = [wt.HWND, ct.POINTER(wt.DWORD)]
    user.SetProcessDPIAware()


def check_stop(starting=False):
    if user.GetAsyncKeyState(0x1B) & (0x8000 if starting else 0x8001):
        raise InterruptedError("已按 Esc 停止")


class Desktop:
    def __init__(self, title):
        self.hwnd = user.GetForegroundWindow()
        pid = wt.DWORD()
        if not user.GetWindowThreadProcessId(self.hwnd, ct.byref(pid)) or pid.value == os.getpid():
            raise ValueError("请先切换到游戏窗口")
        self.pid = pid.value
        name = ct.create_unicode_buffer(512)
        user.GetWindowTextW(self.hwnd, name, len(name))
        if not title.strip() or title.strip().casefold() not in name.value.casefold():
            raise ValueError("前台窗口标题不匹配，请切回游戏或修改标题关键词")
        self.bounds = self.rectangle()

    def rectangle(self):
        rect, pt = wt.RECT(), wt.POINT()
        pid = wt.DWORD()
        if (user.GetForegroundWindow() != self.hwnd or
                not user.GetWindowThreadProcessId(self.hwnd, ct.byref(pid)) or pid.value != self.pid or
                not user.GetClientRect(self.hwnd, ct.byref(rect)) or
                not user.ClientToScreen(self.hwnd, ct.byref(pt)) or
                rect.right < 480 or rect.bottom < 320):
            raise InterruptedError("游戏失去焦点或窗口不可用")
        return pt.x, pt.y, pt.x+rect.right, pt.y+rect.bottom

    def guard(self):
        check_stop()
        if self.rectangle() != self.bounds:
            raise InterruptedError("游戏窗口发生移动或缩放，请重新校准")

    def capture(self):
        self.guard()
        frame = ImageGrab.grab(bbox=self.bounds, all_screens=True).convert("RGB")
        self.guard()
        return frame

    def position(self, point):
        self.guard()
        left, top, right, bottom = self.bounds
        x, y = point[0]+left, point[1]+top
        if not left <= x < right or not top <= y < bottom:
            raise InterruptedError("点击越界")
        if user.GetAncestor(user.WindowFromPoint(wt.POINT(x,y)), 2) != self.hwnd:
            raise InterruptedError("目标被遮挡")
        if not user.SetCursorPos(x, y):
            raise InterruptedError("无法定位鼠标")
        self.guard()
        p = wt.POINT()
        if not user.GetCursorPos(ct.byref(p)) or (p.x,p.y) != (x,y):
            raise InterruptedError("鼠标偏离目标")

    def click(self, point):
        self.position(point)
        user.mouse_event(2, 0, 0, 0, 0)
        try:
            time.sleep(.055)
        finally:
            user.mouse_event(4, 0, 0, 0, 0)

    def scroll(self, start, end):
        self.position(start)
        user.mouse_event(0x800, 0, 0, -120, 0)

    def close(self):
        pass


class Mumu:
    def __init__(self, root, instance, package):
        folder = Path(root).resolve()
        sdk = next((folder/base/'shell/sdk/external_renderer_ipc.dll'
                    for base in ('nx_device/15.0', 'nx_device/12.0', '')
                    if (folder/base/'shell/sdk/external_renderer_ipc.dll').is_file()), None)
        if not sdk:
            raise ValueError("未找到 MuMu 官方 SDK，请选择含 nx_device 或 shell 的安装目录")
        dll = ct.WinDLL(str(sdk))
        integer = ct.c_int
        ptr = ct.POINTER(integer)

        def bind(name, *types):
            fn = getattr(dll, "nemu_"+name)
            fn.argtypes = list(types)
            fn.restype = integer
            return fn

        connect = bind("connect", ct.c_wchar_p, integer)
        self.disconnect = bind("disconnect", integer)
        display = bind("get_display_id", integer, ct.c_char_p, integer)
        self.read = bind("capture_display", integer, integer, integer, ptr, ptr, ct.c_void_p)
        self.down = bind("input_event_finger_touch_down", *([integer]*5))
        self.up = bind("input_event_finger_touch_up", *([integer]*3))
        self.handle = connect(str(folder), int(instance))
        if self.handle <= 0:
            raise RuntimeError("MuMu 连接失败，请核对实例编号和安装目录")
        try:
            self.screen = display(self.handle, package.strip().encode(), 0) if package.strip() else 0
            if self.screen < 0:
                raise RuntimeError("找不到游戏画面，请核对包名")
            w, h = integer(), integer()
            if (self.read(self.handle, self.screen, 0, ct.byref(w), ct.byref(h), None)
                    or not (480 <= w.value <= 8192 and 320 <= h.value <= 8192)):
                raise RuntimeError("MuMu 未返回有效分辨率")
            self.size = w.value, h.value
            self.buffer = ct.create_string_buffer(w.value*h.value*4)
        except Exception:
            self.close()
            raise

    def capture(self):
        check_stop()
        w, h = map(ct.c_int, self.size)
        if (self.read(self.handle, self.screen, len(self.buffer), ct.byref(w), ct.byref(h), self.buffer)
                or (w.value,h.value) != self.size):
            raise InterruptedError("MuMu 取图失败或分辨率改变")
        return Image.frombytes("RGBA", self.size, self.buffer.raw, "raw", "RGBA", 0, -1).convert("RGB")

    def gesture(self, points, delay):
        pressed = False
        try:
            for x, y in points:
                check_stop()
                if not 0 <= x < self.size[0] or not 0 <= y < self.size[1]:
                    raise InterruptedError("触控越界")
                if self.down(self.handle, self.screen, 1, x, y):
                    raise InterruptedError("MuMu 触控失败，请检查 SDK 版本")
                pressed = True
                time.sleep(delay)
        finally:
            if pressed and self.up(self.handle, self.screen, 1):
                raise InterruptedError("MuMu 松开触控失败，请检查画面")

    def click(self, point):
        self.gesture([point], .06)

    def scroll(self, start, end):
        x, y = start
        self.gesture([(x,round(y+(end[1]-y)*i/20)) for i in range(21)]+[end]*5, .02)

    def close(self):
        if self.handle:
            self.disconnect(self.handle)
            self.handle = 0
