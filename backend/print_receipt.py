#!/usr/bin/env python3
# PLM & ERP - Pipsta AP1400 Belegdruck (ESC/POS)
# Methode 1: WinUSB direkt via ctypes (kein libusb noetig, erfordert Zadig)
# Methode 2: Windows-Spooler via pywin32 (Fallback)
# pip install pywin32
import sys, json, argparse, ctypes
from datetime import datetime

# ── ESC/POS ───────────────────────────────────────────────────
ESC=b'\x1b'
ALIGN_L=ESC+b'\x61\x00'
BOLD_ON=ESC+b'\x45\x01'; BOLD_OFF=ESC+b'\x45\x00'
FONT_A=ESC+b'\x4d\x00'; FONT_B=ESC+b'\x4d\x01'
NL=b'\x0a'
LINE_W=32  # default, overridden per print job

def e(t): return str(t).encode('cp437', errors='replace')
def rnd5(v): import math; return math.floor(float(v) * 20) / 20
def money(v): return f'{float(v):.2f}'
def pct(v): v=float(v); return f'{v:g}%'

def sep(w=LINE_W): return ALIGN_L+e('-'*w)+NL

def row(text='', bold=False, small=False, centered=False, w=LINE_W):
    o=ALIGN_L
    o+=BOLD_ON if bold else b''
    o+=FONT_B if small else b''
    if centered:
        t=str(text); pad=max(0,(w-len(t))//2)
        o+=e(' '*pad+t)
    else:
        o+=e(str(text))
    o+=NL
    o+=FONT_A if small else b''
    o+=BOLD_OFF if bold else b''
    return o

def lr(label, value, w=LINE_W):
    lbl=str(label)[:w-10]; val=str(value)
    return ALIGN_L+e(lbl+' '*max(1,w-len(lbl)-len(val))+val)+NL

# Druckparameter Zeile für Zeile: Name links, Wert rechts, leere Werte weg
def param_rows(params, w=LINE_W):
    o=b''
    for k,v in params.items():
        vs=str(v).strip()
        if vs and vs not in ('-','None'): o+=lr(str(k)[:14],vs[:16],w=w)
    return o

def build_receipt(data):
    w   = int(data.get('line_width') or LINE_W)
    s_dt  = data.get('show_datetime',  True)
    s_cu  = data.get('show_customer',  True)
    s_nr  = data.get('show_item_number', True)
    s_no  = data.get('show_notes',     True)
    header=data.get('header') or 'PLM & ERP'
    name=data.get('name') or '-'; number=data.get('number') or ''
    code=data.get('code') or ''  # Kurzcode wie auf dem Teil, z.B. K7M-3
    desc=data.get('desc') or ''; qty=data.get('qty',1); unit=data.get('unit','Stk')
    price=data.get('price'); params=data.get('params') or {}
    customer=data.get('customer') or ''; notes=data.get('notes') or ''
    footer=data.get('footer') or ''
    now=datetime.now().strftime('%d.%m.%Y  %H:%M')
    o=NL+ALIGN_L
    o+=row(header,bold=True,centered=True,w=w)
    if s_dt: o+=row(now,small=True,centered=True,w=w)
    if s_cu and customer: o+=row(customer,small=True,centered=True,w=w)
    o+=sep(w)
    if s_nr and number: o+=row(number,bold=True,w=w)
    # Kurzcode in Klammern hinter dem Namen — er zeigt auch die Revision
    o+=row(f'{name} ({code})' if code else name,bold=True,w=w)
    if desc and desc!=name: o+=row(desc,small=True,w=w)
    if s_no and notes: o+=row(notes,small=True,w=w)
    qty_line = f'{qty} {unit}'.strip() if qty is not None else ''
    t = data.get('labels') or {}
    total = None
    if price is not None:
        # Rabatte aus dem Auftrag unter dem Preis: Position, dann ganzer Auftrag
        gross = price * (qty or 0); total = gross
        o+=lr(qty_line, f'CHF {money(gross)}', w=w)
        ipct = data.get('item_discount_pct') or 0
        if ipct:
            d = total * ipct / 100; total -= d
            o+=lr(f"  {t.get('discount') or 'Rabatt'} {pct(ipct)}", f'-{money(d)}', w=w)
        opct = data.get('order_discount_pct') or 0
        if opct:
            d = total * opct / 100; total -= d
            o+=lr(f"{t.get('discount') or 'Rabatt'} {pct(opct)}", f'-{money(d)}', w=w)
    elif qty_line:
        o+=row(qty_line, w=w)
    o+=sep(w)
    if params:
        o+=row(data.get('params_title') or 'DRUCKPARAMETER',bold=True,w=w)
        o+=param_rows(params,w)
        o+=sep(w)
    if total is not None:
        o+=row(f"{t.get('total') or 'Total'} CHF {rnd5(total):.2f}",bold=True,centered=True,w=w); o+=sep(w)
    if footer: o+=row(footer,small=True,centered=True,w=w)
    o+=NL*3
    return o

def _ensure_qrcode():
    try:
        import qrcode
        return qrcode
    except ImportError:
        import subprocess
        print("INFO: Installiere qrcode...", file=sys.stderr)
        subprocess.run([sys.executable, '-m', 'pip', 'install', 'qrcode', '--quiet'],
                       check=True, capture_output=True)
        import qrcode
        return qrcode


def build_label(data):
    """Rohmaterial-Etikett: Text + QR als Halbblock-Zeichen (identisch mit c22ce470)"""
    # Schritt 1: Text — identisch mit Produktion
    text_part = build_receipt(data)

    # QR nur wenn in Einstellungen aktiviert
    if not data.get('show_qr', True):
        return text_part

    art_nr  = (data.get('article_number') or data.get('number') or '').strip()
    lot     = (data.get('lot_number') or '').strip()
    qr_data = art_nr or lot
    if not qr_data:
        return text_part

    try:
        _qr = _ensure_qrcode()
    except Exception:
        return text_part

    FULL = '█'; UPPER = '▀'; LOWER = '▄'; SPC = ' '
    w = int(data.get('line_width') or LINE_W)

    qrc = _qr.QRCode(
        version=None,
        error_correction=_qr.constants.ERROR_CORRECT_L,
        box_size=1, border=1)
    qrc.add_data(qr_data)
    qrc.make(fit=True)
    matrix = qrc.get_matrix()
    size   = len(matrix)

    # Sicherheit: nie breiter als Druckerzeile
    if size > w:
        return text_part

    pad = max(0, (w - size) // 2)

    qr_out = b''
    for y in range(0, size, 2):
        line = SPC * pad
        for x in range(size):
            top = matrix[y][x]
            bot = matrix[y+1][x] if (y+1) < size else False
            if   top and bot:  line += FULL
            elif top:          line += UPPER
            elif bot:          line += LOWER
            else:              line += SPC
        qr_out += ALIGN_L + e(line) + NL
    qr_out += NL * 3

    return text_part.rstrip(b'\x0a') + NL + qr_out


def build_multi_receipt(data):
    w   = int(data.get('line_width') or LINE_W)
    s_dt  = data.get('show_datetime',  True)
    s_cu  = data.get('show_customer',  True)
    s_nr  = data.get('show_item_number', True)
    s_no  = data.get('show_notes',     True)
    header=data.get('header') or 'PLM & ERP'
    customer=data.get('customer') or ''
    items=data.get('items') or []
    total=data.get('total')
    t=data.get('labels') or {}
    footer=data.get('footer') or ''
    now=datetime.now().strftime('%d.%m.%Y  %H:%M')
    o=NL+ALIGN_L
    o+=row(header,bold=True,centered=True,w=w)
    if s_dt: o+=row(now,small=True,centered=True,w=w)
    if s_cu and customer: o+=row(customer,small=True,centered=True,w=w)
    o+=sep(w)
    for item in items:
        name=item.get('name') or '-'; number=item.get('number') or ''
        code=item.get('code') or ''
        qty=item.get('qty',1); unit=item.get('unit','Stk')
        price=item.get('price'); notes=item.get('notes') or ''
        if s_nr and number: o+=row(number,small=True,w=w)
        o+=row(f'{name} ({code})' if code else name,bold=True,w=w)
        if s_no and notes: o+=row(notes,small=True,w=w)
        if price is not None:
            o+=lr(f'{qty} {unit}',f'CHF {money(price)}',w=w)
            if item.get('discount_pct'):
                o+=lr(f"  {t.get('discount') or 'Rabatt'} {pct(item['discount_pct'])}", f"-{money(item.get('discount') or 0)}", w=w)
        else:
            o+=row(f'{qty} {unit}',small=True,w=w)
        # „Alle mit Parametern“: die Druckparameter unter jeder Position
        o+=param_rows(item.get('params') or {},w)
        o+=sep(w)
    if total is not None:
        # Rabatt des ganzen Auftrags unten, wie auf der Rechnung
        if data.get('discount_pct'):
            o+=lr(t.get('subtotal') or 'Zwischentotal', f"CHF {money(data.get('subtotal') or 0)}", w=w)
            o+=lr(f"{t.get('discount') or 'Rabatt'} {pct(data['discount_pct'])}", f"-{money(data.get('discount_amount') or 0)}", w=w)
        o+=row(f"{t.get('total') or 'Total'} CHF {rnd5(total):.2f}",bold=True,centered=True,w=w)
        o+=sep(w)
    if footer: o+=row(footer,small=True,centered=True,w=w)
    o+=NL*3
    return o

def build_order_receipt(data):
    """Quittung zu einem Auftrag: Positionen mit Preis und Rabatt, Summen wie
    auf der Rechnung (Zwischentotal, Rabatt, Arbeitszeit, MwSt., Total auf 5 Rappen)"""
    w   = int(data.get('line_width') or LINE_W)
    s_dt  = data.get('show_datetime',  True)
    s_cu  = data.get('show_customer',  True)
    s_nr  = data.get('show_item_number', True)
    s_no  = data.get('show_notes',     True)
    t = data.get('labels') or {}
    L = lambda k, d: t.get(k) or d
    now=datetime.now().strftime('%d.%m.%Y  %H:%M')
    o=NL+ALIGN_L
    o+=row(data.get('header') or 'PLM & ERP',bold=True,centered=True,w=w)
    if s_dt: o+=row(now,small=True,centered=True,w=w)
    if s_cu and data.get('customer'): o+=row(data['customer'],small=True,centered=True,w=w)
    if data.get('doc'): o+=row(data['doc'],small=True,centered=True,w=w)
    o+=sep(w)
    for it in data.get('items') or []:
        if s_nr and it.get('number'): o+=row(it['number'],small=True,w=w)
        o+=row(it.get('name') or '-',bold=True,w=w)
        if s_no and it.get('notes'): o+=row(it['notes'],small=True,w=w)
        o+=lr(f"{it.get('qty')} {it.get('unit') or ''} x {money(it.get('price') or 0)}".replace('  ',' '), money(it.get('gross') or 0), w=w)
        if it.get('discount_pct'):
            o+=lr(f"  {L('discount','Rabatt')} {pct(it['discount_pct'])}", '-'+money(it.get('discount') or 0), w=w)
    for wk in data.get('work') or []:
        o+=row(wk.get('label') or 'Arbeitszeit',bold=True,w=w)
        o+=lr(f"{wk.get('hours'):g} h x {money(wk.get('rate') or 0)}", money(wk.get('total') or 0), w=w)
    o+=sep(w)
    if data.get('discount_pct'):
        o+=lr(L('subtotal','Zwischentotal'), money(data.get('subtotal') or 0), w=w)
        o+=lr(f"{L('discount','Rabatt')} {pct(data['discount_pct'])}", '-'+money(data.get('discount_amount') or 0), w=w)
    if data.get('tax_amount') is not None:
        o+=lr(f"{L('vat','MwSt.')} {pct(data.get('tax_rate') or 0)}", money(data['tax_amount']), w=w)
    o+=row(f"{L('total','Total')} CHF {rnd5(data.get('total') or 0):.2f}",bold=True,centered=True,w=w)
    o+=sep(w)
    if data.get('footer'): o+=row(data['footer'],small=True,centered=True,w=w)
    o+=NL*3
    return o

def preview_text(raw):
    """Beleg als lesbarer Text, ohne Steuerzeichen — zum Prüfen ohne Drucker"""
    import re
    return re.sub(rb'\x1b..', b'', raw, flags=re.S).decode('cp437', errors='replace').strip('\n')

# ── Geraetepfade aus Registry ─────────────────────────────────
def _reg_paths_for_guid(guid):
    try:
        import winreg
    except ImportError:
        return []
    base = f'SYSTEM\\CurrentControlSet\\Control\\DeviceClasses\\{guid}'
    paths = []
    try: root = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, base)
    except OSError: return paths
    i = 0
    while True:
        try: sub = winreg.EnumKey(root, i); i += 1
        except OSError: break
        if sub.startswith('##?#'):
            paths.append('\\\\?\\' + sub[4:])
    winreg.CloseKey(root)
    return paths

def find_device_paths():
    # Zadig/WinUSB registriert unter USB_DEVICE GUID oder USBPRINT GUID
    guids = [
        '{A5DCBF10-6530-11D2-901F-00C04FB951ED}',  # GUID_DEVINTERFACE_USB_DEVICE
        '{28d78fad-5a12-11d1-ae5b-0000f803a8c2}',  # GUID_DEVINTERFACE_USBPRINT
    ]
    paths = []
    seen = set()
    for g in guids:
        for p in _reg_paths_for_guid(g):
            if p not in seen and '0483' in p.upper():
                seen.add(p); paths.append(p)
    # Alle Pfade falls VID-Filter nichts findet
    if not paths:
        for g in guids:
            for p in _reg_paths_for_guid(g):
                if p not in seen:
                    seen.add(p); paths.append(p)
    return paths

# ── WinUSB ctypes Strukturen ──────────────────────────────────
class USB_INTERFACE_DESCRIPTOR(ctypes.Structure):
    _fields_ = [
        ('bLength',            ctypes.c_uint8),
        ('bDescriptorType',    ctypes.c_uint8),
        ('bInterfaceNumber',   ctypes.c_uint8),
        ('bAlternateSetting',  ctypes.c_uint8),
        ('bNumEndpoints',      ctypes.c_uint8),
        ('bInterfaceClass',    ctypes.c_uint8),
        ('bInterfaceSubClass', ctypes.c_uint8),
        ('bInterfaceProtocol', ctypes.c_uint8),
        ('iInterface',         ctypes.c_uint8),
    ]

class WINUSB_PIPE_INFORMATION(ctypes.Structure):
    _fields_ = [
        ('PipeType',          ctypes.c_int),
        ('PipeId',            ctypes.c_uint8),
        ('MaximumPacketSize', ctypes.c_uint16),
        ('Interval',          ctypes.c_uint8),
    ]

def print_winusb(data):
    try:
        import ctypes.wintypes as wt
    except (ImportError, ValueError):
        raise RuntimeError("WinUSB nicht verfügbar (kein Windows)")
    paths = find_device_paths()
    if not paths:
        raise RuntimeError(
            "Kein WinUSB-Geraet gefunden. Zadig ausgefuehrt? "
            "Drucker eingesteckt und eingeschaltet?"
        )

    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    try:
        wusb = ctypes.WinDLL('winusb', use_last_error=True)
    except OSError:
        raise RuntimeError("winusb.dll nicht gefunden – Windows-Installation beschaedigt?")

    GENERIC_RW            = 0xC0000000
    OPEN_EXISTING         = 3
    FILE_FLAG_OVERLAPPED  = 0x40000000  # WinUsb_Initialize erfordert dieses Flag

    last_err = [f'Pfade gefunden: {paths}']
    for path in paths:
        h = k32.CreateFileW(path, GENERIC_RW, 0, None, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, None)
        hval = ctypes.cast(h, ctypes.c_void_p).value
        if hval == ctypes.cast(wt.HANDLE(-1), ctypes.c_void_p).value:
            last_err.append(f'{path}: CreateFile fehlgeschlagen (err={ctypes.get_last_error()})')
            continue

        intf = ctypes.c_void_p()
        if not wusb.WinUsb_Initialize(h, ctypes.byref(intf)):
            last_err.append(f'{path}: WinUsb_Initialize fehlgeschlagen (err={ctypes.get_last_error()})')
            k32.CloseHandle(h)
            continue

        try:
            iface = USB_INTERFACE_DESCRIPTOR()
            wusb.WinUsb_QueryInterfaceSettings(intf, 0, ctypes.byref(iface))

            ep_out = None
            BULK = 3
            for i in range(iface.bNumEndpoints):
                pi = WINUSB_PIPE_INFORMATION()
                if wusb.WinUsb_QueryPipe(intf, 0, i, ctypes.byref(pi)):
                    if pi.PipeType == BULK and not (pi.PipeId & 0x80):
                        ep_out = pi.PipeId
                        break

            if ep_out is None:
                # Pipsta klassisch: EP 0x02
                ep_out = 0x02

            transferred = wt.ULONG(0)
            chunk = 64
            for i in range(0, len(data), chunk):
                seg = data[i:i+chunk]
                buf = (ctypes.c_uint8 * len(seg))(*seg)
                if not wusb.WinUsb_WritePipe(intf, ep_out, buf, len(seg),
                                              ctypes.byref(transferred), None):
                    raise RuntimeError(
                        f'WinUsb_WritePipe fehlgeschlagen (err={ctypes.get_last_error()}, ep=0x{ep_out:02x})'
                    )

            wusb.WinUsb_Free(intf)
            k32.CloseHandle(h)
            return path

        except Exception as ex:
            wusb.WinUsb_Free(intf)
            k32.CloseHandle(h)
            raise

    raise RuntimeError("WinUSB-Zugriff fehlgeschlagen:\n" + "\n".join(last_err))

# ── PyUSB Fallback ───────────────────────────────────────────
PIPSTA_VID = 0x0483
PIPSTA_PID = 0xA053

def print_pyusb(data):
    try:
        import usb.core, usb.util, usb.backend.libusb1
    except ImportError:
        raise RuntimeError("pyusb nicht installiert.")

    backend = None
    try:
        import libusb
        backend = usb.backend.libusb1.get_backend(find_library=lambda x: libusb.dll._name)
    except Exception:
        backend = usb.backend.libusb1.get_backend()

    if backend is None:
        raise RuntimeError("libusb-Backend nicht gefunden.")

    dev = usb.core.find(idVendor=PIPSTA_VID, idProduct=PIPSTA_PID, backend=backend)
    if dev is None:
        raise RuntimeError(f"Pipsta (VID_{PIPSTA_VID:04X}&PID_{PIPSTA_PID:04X}) nicht gefunden.")

    if dev.is_kernel_driver_active(0):
        dev.detach_kernel_driver(0)
    dev.set_configuration()
    cfg = dev.get_active_configuration()
    intf = cfg[(0, 0)]
    ep_out = usb.util.find_descriptor(intf, custom_match=lambda ep: (
        usb.util.endpoint_direction(ep.bEndpointAddress) == usb.util.ENDPOINT_OUT
        and (ep.bmAttributes & 0x03) == usb.util.ENDPOINT_TYPE_BULK
    ))
    if ep_out is None:
        raise RuntimeError("Bulk-OUT-Endpoint nicht gefunden.")
    chunk = 64
    for i in range(0, len(data), chunk):
        ep_out.write(data[i:i+chunk])
    usb.util.dispose_resources(dev)

# ── Spooler-Fallback ──────────────────────────────────────────
def print_spooler(data, preferred=''):
    try:
        import win32print
    except ImportError:
        raise RuntimeError("pywin32 nicht installiert.")
    ps = [p[2] for p in win32print.EnumPrinters(
        win32print.PRINTER_ENUM_LOCAL | win32print.PRINTER_ENUM_CONNECTIONS)]
    if not ps: raise RuntimeError("Kein Drucker gefunden.")
    name = None
    if preferred:
        for p in ps:
            if preferred.lower() in p.lower(): name=p; break
    if not name:
        for kw in ['pipsta','ap1400','generic','text']:
            for p in ps:
                if kw in p.lower(): name=p; break
            if name: break
    if not name: name = ps[0]
    h = win32print.OpenPrinter(name)
    try:
        win32print.StartDocPrinter(h, 1, ("PLM Beleg", None, "RAW"))
        try:
            win32print.StartPagePrinter(h)
            win32print.WritePrinter(h, data)
            win32print.EndPagePrinter(h)
        finally:
            win32print.EndDocPrinter(h)
    finally:
        win32print.ClosePrinter(h)
    return name

# ── Main ──────────────────────────────────────────────────────
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', default=None)
    parser.add_argument('--printer', default='')
    parser.add_argument('--mode', default='single')
    parser.add_argument('--preview', action='store_true', help='nur als Text ausgeben, nicht drucken')
    args = parser.parse_args()

    try:
        raw = args.data if args.data else sys.stdin.read()
        if not raw:
            print("FEHLER: Keine Daten (--data erwartet)", file=sys.stderr); sys.exit(1)
        data = json.loads(raw)
    except json.JSONDecodeError as ex:
        print(f"FEHLER: Ungültiges JSON - {ex}", file=sys.stderr); sys.exit(1)

    try:
        if args.mode == 'label':
            receipt = build_label(data)
        elif args.mode == 'multi':
            receipt = build_multi_receipt(data)
        elif args.mode == 'order':
            receipt = build_order_receipt(data)
        else:
            receipt = build_receipt(data)
        if args.preview:
            try: sys.stdout.reconfigure(encoding='utf-8')
            except Exception: pass
            sys.stdout.write(preview_text(receipt) + '\n')
            return
        err1 = err2 = None
        try:
            used = print_winusb(receipt)
            print(f"OK: Beleg via WinUSB gedruckt ({used})")
            return
        except Exception as ex:
            err1 = ex
            print(f"INFO: WinUSB fehlgeschlagen: {ex}", file=sys.stderr)
        try:
            print_pyusb(receipt)
            print("OK: Beleg via PyUSB gedruckt")
            return
        except Exception as ex:
            err2 = ex
            print(f"INFO: PyUSB fehlgeschlagen: {ex}", file=sys.stderr)
        try:
            name = print_spooler(receipt, args.printer)
            print(f"OK: Beleg via Spooler gedruckt auf '{name}'")
        except Exception as sp_err:
            raise RuntimeError(f"WinUSB: {err1} | PyUSB: {err2} | Spooler: {sp_err}")
    except Exception as ex:
        print(f"FEHLER: {ex}", file=sys.stderr); sys.exit(1)

if __name__ == '__main__':
    main()
