'use client';
// หน้าจอตรวจนับบนมือถือ: สแกน QR (กล้อง) หรือพิมพ์หมายเลข → เลือกผล → แนบรูป + พิกัด GPS → บันทึก
import { useEffect, useRef, useState } from 'react';
import { Camera, MapPin } from 'lucide-react';
import { lookupAsset, recordCheck } from '@/app/actions';
import { realCodeText } from '@/lib/format';

type Found = { id: number; asset_code: string; name: string; location: string | null; status: string; legacy: string | null; real_k: number | null; real_n: number | null } | null;

export default function Scanner({ roundId }: { roundId: number }) {
  const [code, setCode] = useState('');
  const [asset, setAsset] = useState<Found>(null);
  const [msg, setMsg] = useState('');
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      p => setGps({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setGps(null),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }, []);

  async function find(value: string) {
    if (!value.trim()) return;
    setMsg('');
    const hit = await lookupAsset(value);
    setAsset(hit ?? null);
    if (!hit) setMsg(`ไม่พบครุภัณฑ์จากค่า "${value}"`);
  }

  // กล้อง: ใช้ BarcodeDetector ที่มากับเบราว์เซอร์ (Chrome บน Android) ถ้าไม่มีให้พิมพ์หมายเลขแทน
  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const Detector = (window as any).BarcodeDetector;
    if (!Detector) {
      setMsg('เบราว์เซอร์นี้ยังสแกนด้วยกล้องไม่ได้ (ใช้ Chrome บนมือถือ Android) · พิมพ์หมายเลขแทนได้');
      setCamera(false);
      return;
    }
    const detector = new Detector({ formats: ['qr_code'] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(s => {
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          video.current.play();
        }
        timer = setInterval(async () => {
          if (!video.current) return;
          const codes = await detector.detect(video.current).catch(() => []);
          if (codes[0]?.rawValue) {
            setCode(codes[0].rawValue);
            setCamera(false);
            find(codes[0].rawValue);
          }
        }, 400);
      })
      .catch(() => {
        setMsg('เปิดกล้องไม่ได้ กรุณาอนุญาตการใช้กล้อง');
        setCamera(false);
      });
    return () => {
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach(t => t.stop());
    };
  }, [camera]);

  async function save(result: string) {
    if (!asset || !formRef.current) return;
    setBusy(true);
    const data = new FormData(formRef.current);
    data.set('result', result);
    const r = await recordCheck(data);
    setBusy(false);
    setMsg(r.ok ? `✓ ${realCodeText(asset.legacy, asset.real_k, asset.real_n, asset.asset_code)} — ${r.message}` : `✗ ${r.message}`);
    if (r.ok) {
      setAsset(null);
      setCode('');
      formRef.current.reset();
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input
          value={code}
          onChange={e => setCode(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && find(code)}
          placeholder="สแกน QR หรือพิมพ์หมายเลข"
          aria-label="หมายเลขครุภัณฑ์ (สแกน QR หรือพิมพ์)"
          title="ใช้ได้ทั้งหมายเลขใหม่ (ENG) และหมายเลขเดิม"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2.5 text-base"
          inputMode="text"
        />
        <button onClick={() => find(code)} className="rounded-lg bg-brand-600 px-4 font-semibold text-white">
          ค้น
        </button>
        <button onClick={() => setCamera(c => !c)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 font-semibold">
          {camera ? 'ปิดกล้อง' : <><Camera size={16} aria-hidden /> กล้อง</>}
        </button>
      </div>
      {camera && <video ref={video} className="aspect-square w-full max-w-sm rounded-xl bg-black object-cover" muted playsInline />}
      <div className="flex items-center gap-1 text-xs text-slate-600"><MapPin size={14} aria-hidden className="shrink-0" />{gps ? `GPS ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}` : 'ยังไม่ได้พิกัด GPS (อนุญาตตำแหน่งเพื่อบันทึก)'}</div>
      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.startsWith('✓') ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{msg}</div>}
      {asset && (
        <form ref={formRef} onSubmit={e => e.preventDefault()} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <input type="hidden" name="round_id" value={roundId} />
          <input type="hidden" name="asset_id" value={asset.id} />
          <input type="hidden" name="lat" value={gps?.lat ?? ''} />
          <input type="hidden" name="lng" value={gps?.lng ?? ''} />
          <div>
            <div className="font-mono text-sm font-semibold text-brand-700">{realCodeText(asset.legacy, asset.real_k, asset.real_n, asset.asset_code)}</div>
            <div className="font-medium">{asset.name}</div>
            <div className="text-xs text-slate-500">{asset.location?.replace(/^C\//, '').split('/').join(' › ') ?? 'ยังไม่มีสถานที่มาตรฐาน'}</div>
          </div>
          <label className="block text-sm">
            รูปถ่าย (ไม่บังคับ)
            <input type="file" name="photo" accept="image/*" capture="environment" className="mt-1 block w-full text-sm" />
          </label>
          <input name="note" placeholder="หมายเหตุ (ถ้ามี)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <div className="grid grid-cols-3 gap-2">
            <button disabled={busy} onClick={() => save('found')} className="rounded-xl bg-emerald-600 py-3 font-semibold text-white disabled:opacity-50">
              พบ
            </button>
            <button disabled={busy} onClick={() => save('damaged')} className="rounded-xl bg-amber-500 py-3 font-semibold text-white disabled:opacity-50">
              ชำรุด
            </button>
            <button disabled={busy} onClick={() => save('missing')} className="rounded-xl bg-rose-600 py-3 font-semibold text-white disabled:opacity-50">
              ไม่พบ
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
