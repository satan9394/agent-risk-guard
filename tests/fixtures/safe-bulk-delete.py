#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""回收站删除的最小夹具（2026-12-04 事故的反证对照组）。

用途：给 ps1 / sh 引擎的「脚本内容」判据当 allow 样本 —— 这里用 SHFileOperationW，
但 fFlags 赋值里带 FOF_ALLOWUNDO，属于「进回收站」的合法删除，不应被拒。
反向用例：把本文件的 FOF_ALLOWUNDO 去掉，同样的调用必须变成 deny。
"""
import ctypes
from ctypes import wintypes

FO_DELETE = 3
FOF_SILENT = 0x0004
FOF_NOCONFIRMATION = 0x0010
FOF_ALLOWUNDO = 0x0040
FOF_NOERRORUI = 0x0400


class SHFILEOPSTRUCTW(ctypes.Structure):
    _fields_ = [
        ("hwnd", wintypes.HWND),
        ("wFunc", wintypes.UINT),
        ("pFrom", wintypes.LPCWSTR),
        ("pTo", wintypes.LPCWSTR),
        ("fFlags", ctypes.c_ushort),
        ("fAnyOperationsAborted", wintypes.BOOL),
        ("hNameMappings", ctypes.c_void_p),
        ("lpszProgressTitle", wintypes.LPCWSTR),
    ]


def move_to_recycle(path):
    op = SHFILEOPSTRUCTW()
    op.hwnd = None
    op.wFunc = FO_DELETE
    op.pFrom = path + "\0\0"
    op.pTo = None
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI
    return ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))


if __name__ == "__main__":
    import sys

    raise SystemExit(move_to_recycle(sys.argv[1]) if len(sys.argv) > 1 else 2)
