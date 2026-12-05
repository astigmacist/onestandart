import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Camera,Download,ImagePlus} from 'lucide-react';
import type QrScanner from 'qr-scanner';
import type {Asset,WastePoint} from '../../../packages/domain/src/index';
import {Modal} from './ui';
import {parseWasteCode,wastePointUrl} from './waste-qr';
import './waste-tools.css';

function xml(value:string){return value.replace(/[<>&"']/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[char]!));}

export function WasteQrCard({point,asset}:{point:WastePoint;asset:Asset}){
  const [svg,setSvg]=useState(''),[error,setError]=useState('');
  // Labels printed from a local/native preview still open the public product on a phone.
  const link=wastePointUrl(point.qrToken);
  useEffect(()=>{
    let active=true;setSvg('');setError('');
    import('qrcode').then(module=>module.default.toString(link,{type:'svg',errorCorrectionLevel:'M',margin:4,width:280}))
      .then(result=>{if(active)setSvg(result)}).catch(()=>{if(active)setError('Не удалось создать QR-код. Повторно откройте карточку.')});
    return()=>{active=false};
  },[link]);
  function download(){
    const label=`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="720" viewBox="0 0 600 720"><rect width="600" height="720" fill="white"/><text x="300" y="48" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" fill="#172132">One Standart</text><text x="300" y="88" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" fill="#172132">${xml(point.code)}</text><g transform="translate(60 110)">${svg.replace(/width="[^"]*"/, 'width="480"').replace(/height="[^"]*"/, 'height="480"')}</g><text x="300" y="630" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" fill="#172132">${xml(asset.name.slice(0,48))}</text><text x="300" y="662" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" fill="#556070">${xml(asset.address.slice(0,60))}</text><text x="300" y="698" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#556070">Учебная площадка · one.ctandart.kz</text></svg>`;
    const objectUrl=URL.createObjectURL(new Blob([label],{type:'image/svg+xml;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.href=objectUrl;anchor.download=`One-Standart-${point.code}.svg`;anchor.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
  }
  return <div className="waste-qr-card">
    {svg?<img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={`QR-код площадки ${point.code}`} width={240} height={240}/>:<p role="status">{error||'Создаём QR-код…'}</p>}
    <strong>{point.code}</strong><span>{asset.name}</span>
    <button type="button" className="button secondary" disabled={!svg} onClick={download}><Download size={16}/>Скачать QR для печати</button>
    <a href={link} target="_blank" rel="noreferrer" className="text-button">Открыть ссылку площадки</a>
  </div>;
}

export function WasteScanner({onScan,onClose}:{onScan:(code:string)=>void;onClose:()=>void}){
  const video=useRef<HTMLVideoElement>(null),scanner=useRef<QrScanner|null>(null),alive=useRef(true),pending=useRef(false),finished=useRef(false);
  const [running,setRunning]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[code,setCode]=useState('');
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{if(document.hidden){scanner.current?.stop();setRunning(false)}};
    document.addEventListener('visibilitychange',hide);
    return()=>{alive.current=false;scanner.current?.destroy();scanner.current=null;document.removeEventListener('visibilitychange',hide)};
  },[]);
  function accept(value:string){
    if(!alive.current||finished.current)return;
    const parsed=parseWasteCode(value,window.location.origin);
    if(!parsed){setError('Этот QR не содержит код площадки One Standart.');return;}
    finished.current=true;scanner.current?.stop();onScan(parsed);
  }
  async function start(){
    if(pending.current)return;pending.current=true;setBusy(true);setError('');
    try{
      if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('Камера недоступна. Откройте приложение по HTTPS, выберите фото QR или введите код.');
      const {default:Scanner}=await import('qr-scanner');if(!alive.current)return;
      scanner.current?.destroy();
      const next=new Scanner(video.current!,result=>accept(result.data),{preferredCamera:'environment',maxScansPerSecond:5,highlightScanRegion:true,returnDetailedScanResult:true});scanner.current=next;
      await next.start();if(!alive.current){next.destroy();return;}setRunning(true);
    }catch(caught){if(alive.current){scanner.current?.destroy();scanner.current=null;setRunning(false);setError(caught instanceof Error&&caught.message.startsWith('Камера')?caught.message:'Не удалось включить камеру. Проверьте разрешение или введите код площадки.');}}
    finally{pending.current=false;if(alive.current)setBusy(false);}
  }
  async function readImage(file?:File){
    if(!file||pending.current)return;
    if(file.size>16*1024*1024){setError('Выберите изображение размером до 16 МБ.');return;}
    pending.current=true;setBusy(true);setError('');scanner.current?.stop();setRunning(false);
    try{const {default:Scanner}=await import('qr-scanner');if(!alive.current)return;const result=await Scanner.scanImage(file,{returnDetailedScanResult:true});accept(result.data);}
    catch{if(alive.current)setError('QR-код не найден на изображении. Выберите более чёткое фото или введите код.');}
    finally{pending.current=false;if(alive.current)setBusy(false);}
  }
  function submit(event:FormEvent){event.preventDefault();accept(code)}
  return <Modal title="Сканирование площадки" onClose={onClose}>
    <div className={`waste-camera ${running?'is-running':''}`}><video ref={video} muted playsInline aria-label="Камера сканирования QR"/>{!running&&<span><Camera size={32}/>Наведите камеру на QR площадки</span>}</div>
    <div className="waste-scanner-actions"><button type="button" className="button primary" disabled={busy} onClick={()=>running?(scanner.current?.stop(),setRunning(false)):void start()}><Camera size={17}/>{busy?'Подключение…':running?'Выключить камеру':'Включить камеру'}</button><label className={`button secondary waste-photo-input ${busy?'disabled':''}`}><ImagePlus size={17}/>Фото QR<input type="file" accept="image/*" disabled={busy} aria-label="Выбрать фото QR" onChange={event=>{void readImage(event.currentTarget.files?.[0]);event.currentTarget.value=''}}/></label></div>
    <form onSubmit={submit} className="form-stack waste-code-form"><label>Код площадки или ссылка<input value={code} onChange={event=>setCode(event.target.value)} required maxLength={500} autoCapitalize="none" autoComplete="off" placeholder="Например, WST-001"/></label><button className="button secondary" disabled={busy||!code.trim()}>Открыть площадку</button></form>
    {error&&<p className="form-error" role="alert">{error}</p>}
  </Modal>;
}
