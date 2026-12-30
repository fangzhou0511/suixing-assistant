"""Use the Windows user's DPAPI security context. Bytes travel only over stdio."""
import ctypes as c
import sys
from ctypes import wintypes as w


class Blob(c.Structure):
    _fields_ = [('size', w.DWORD), ('value', c.c_void_p)]


data = sys.stdin.buffer.read(150001)
if not data or len(data) > 150000 or sys.argv[1] not in ('Protect', 'Unprotect'):
    sys.exit(1)
src = c.create_string_buffer(data)
inp = Blob(len(data),c.addressof(src))
entropy = c.create_string_buffer(b'SuixingAssistant/office/v1')
extra = Blob(len(entropy),c.addressof(entropy))
out = Blob()
crypt = c.WinDLL('crypt32', use_last_error=True)
fn = crypt.CryptProtectData if sys.argv[1] == 'Protect' else crypt.CryptUnprotectData
ptr = c.POINTER(Blob)
fn.argtypes = [ptr, c.c_void_p, ptr, c.c_void_p, c.c_void_p, w.DWORD, ptr]
fn.restype = w.BOOL
# CRYPTPROTECT_UI_FORBIDDEN, no machine-wide access.
if not fn(c.byref(inp),None,c.byref(extra),None,None,1,c.byref(out)):
    sys.exit(2)
try:
    sys.stdout.buffer.write(c.string_at(out.value, out.size))
finally:
    c.memset(out.value, 0, out.size)
    kernel = c.WinDLL('kernel32')
    kernel.LocalFree.argtypes = [c.c_void_p]
    kernel.LocalFree.restype = c.c_void_p
    kernel.LocalFree(out.value)
