"""Exercise Windows adapter contracts without operating a real client."""
import ctypes
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/'tools/tiaolv-scan'))
import capture


class CaptureTests(unittest.TestCase):
    @patch('capture.user', create=True)
    def test_desktop_stops_on_focus_change_and_obstruction(self, user):
        user.GetWindowTextW.side_effect = lambda h,buf,size: setattr(buf,'value','燕云十六声')
        user.GetForegroundWindow.return_value=42
        user.GetWindowThreadProcessId.side_effect=lambda h,pid: setattr(pid._obj,'value',99999) or 1
        def bounds(h,rect):
            rect._obj.right=960
            rect._obj.bottom=540
            return 1
        user.GetClientRect.side_effect=bounds
        user.GetAsyncKeyState.return_value=0
        device=capture.Desktop('燕云')
        user.GetAncestor.return_value=43
        with self.assertRaisesRegex(InterruptedError,'遮挡'):
            device.click((50,50))
        user.GetForegroundWindow.return_value=43
        with self.assertRaisesRegex(InterruptedError,'焦点'):
            device.click((50,50))
        user.mouse_event.assert_not_called()

    @patch('capture.time.sleep')
    @patch('capture.check_stop')
    @patch('capture.ct.WinDLL',create=True)
    def test_mumu_bottom_up_rgba_screen_and_release(self, loader, stop, sleep):
        sdk=Mock()
        loader.return_value=sdk
        sdk.nemu_connect.return_value=12
        sdk.nemu_get_display_id.return_value=3
        sdk.nemu_input_event_finger_touch_down.return_value=0
        sdk.nemu_input_event_finger_touch_up.return_value=0
        def read(handle,display,n,w,h,buf):
            self.assertEqual((handle,display),(12,3))
            w._obj.value,h._obj.value=480,320
            if buf is not None:
                self.assertEqual(n,480*320*4)
                ctypes.memmove(buf,bytes([255,0,0,255])*480,480*4)
            return 0
        sdk.nemu_capture_display.side_effect=read
        with tempfile.TemporaryDirectory() as folder:
            dll=Path(folder)/'nx_device/15.0/shell/sdk/external_renderer_ipc.dll'
            dll.parent.mkdir(parents=True)
            dll.touch()
            client=capture.Mumu(folder,0,'example.app')
            image=client.capture()
            self.assertEqual(image.getpixel((0,319)),(255,0,0))
            self.assertEqual(image.getpixel((0,0)),(0,0,0))
            stop.side_effect=[None,InterruptedError('Esc')]
            with self.assertRaises(InterruptedError):
                client.scroll((20,220),(20,50))
            sdk.nemu_input_event_finger_touch_down.assert_called_once_with(12,3,1,20,220)
            sdk.nemu_input_event_finger_touch_up.assert_called_once_with(12,3,1)
            client.close()
            sdk.nemu_disconnect.assert_called_once_with(12)


if __name__=='__main__':
    unittest.main()
