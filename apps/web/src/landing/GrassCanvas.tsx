import {useEffect, useRef, useState} from 'react';
import {grassMedia} from './assets';

/** A small chroma-key compositor. Cached frames stay below ~22 MB on the GPU. */
export default function GrassCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', {alpha:true, premultipliedAlpha:true, antialias:false, powerPreference:'low-power'});
    if (!gl) return;
    let disposed=false, raf=0, visible=true, pointer=.5, smoothed=.5, lastPointer=0, captured=-1;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const compact=matchMedia('(max-width: 700px), (pointer: coarse)').matches;
    const textures:WebGLTexture[]=[];
    const shaders:WebGLShader[]=[];
    const shader=(type:number, source:string) => {
      const result=gl.createShader(type)!;
      gl.shaderSource(result, source); gl.compileShader(result);
      if(!gl.getShaderParameter(result,gl.COMPILE_STATUS)){gl.deleteShader(result);return null;}
      shaders.push(result); return result;
    };
    const vs=shader(gl.VERTEX_SHADER,'attribute vec2 p;varying vec2 uv;void main(){uv=vec2((p.x+1.0)*0.5,1.0-(p.y+1.0)*0.5);gl_Position=vec4(p,0.0,1.0);}');
    const fs=shader(gl.FRAGMENT_SHADER,'precision mediump float;varying vec2 uv;uniform sampler2D a;uniform sampler2D b;uniform float blend;void main(){vec3 c=mix(texture2D(a,uv).rgb,texture2D(b,uv).rgb,blend);float d=c.b-max(c.r,c.g);float alpha=1.0-smoothstep(0.05,0.26,d);c.b=min(c.b,max(c.r,c.g)+0.02);gl_FragColor=vec4(c*alpha,alpha);}');
    if(!vs||!fs)return;
    const program=gl.createProgram()!; gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))return;
    gl.useProgram(program);
    const buffer=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    const pos=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
    const mixLocation=gl.getUniformLocation(program,'blend');
    gl.uniform1i(gl.getUniformLocation(program,'a'),0);gl.uniform1i(gl.getUniformLocation(program,'b'),1);
    const frameCanvas=document.createElement('canvas');frameCanvas.width=720;frameCanvas.height=309;
    const ctx=frameCanvas.getContext('2d');
    function texture(source:TexImageSource) {
      const result=gl!.createTexture()!;gl!.bindTexture(gl!.TEXTURE_2D,result);
      gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_MIN_FILTER,gl!.LINEAR);gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_MAG_FILTER,gl!.LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_WRAP_S,gl!.CLAMP_TO_EDGE);gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_WRAP_T,gl!.CLAMP_TO_EDGE);
      gl!.texImage2D(gl!.TEXTURE_2D,0,gl!.RGBA,gl!.RGBA,gl!.UNSIGNED_BYTE,source);
      return result;
    }
    let stillTexture:WebGLTexture|null=null;
    const still=new Image();still.crossOrigin='anonymous';
    still.onload=()=>{if(disposed)return;try {stillTexture=texture(still);setReady(true);}catch{/* CSS hill remains visible if the source cannot be sampled. */}};
    still.src=grassMedia.still;
    const video=document.createElement('video');video.crossOrigin='anonymous';video.muted=true;video.playsInline=true;video.preload='auto';
    const point=(event:PointerEvent)=>{pointer=Math.max(0,Math.min(1,event.clientX/innerWidth));lastPointer=performance.now();};
    window.addEventListener('pointermove',point,{passive:true});
    const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;},{rootMargin:'200px'});observer.observe(canvas);
    if(!reduced&&!compact){video.src=grassMedia.video;video.addEventListener('canplay',()=>{if(!disposed)void video.play().catch(()=>{});},{once:true});}
    const draw=(now:number)=>{
      if(disposed)return;
      if(!video.paused&&!video.ended&&video.readyState>=2&&ctx&&textures.length<26){
        const frame=Math.floor(video.currentTime/.195);
        if(frame!==captured){captured=frame;try {ctx.drawImage(video,0,0,720,309);textures.push(texture(frameCanvas));setReady(true);}catch{video.pause();}}
      }
      if(visible&&(stillTexture||textures.length)){
        const width=Math.min(1600,Math.round(canvas.clientWidth*Math.min(devicePixelRatio,1.25)));
        const height=Math.round(width*946/2206);
        if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;gl!.viewport(0,0,width,height);}
        const idle=now-lastPointer>1500?Math.sin(now*.0004)*.065+Math.sin(now*.0007)*.025:0;
        const target=reduced?.5:Math.max(0,Math.min(1,pointer+idle));smoothed+=(target-smoothed)*.06;
        const available=textures.length>1?textures:stillTexture?[stillTexture]:textures;
        const phase=smoothed*Math.max(0,available.length-1), index=Math.floor(phase);
        gl!.activeTexture(gl!.TEXTURE0);gl!.bindTexture(gl!.TEXTURE_2D,available[index]);
        gl!.activeTexture(gl!.TEXTURE1);gl!.bindTexture(gl!.TEXTURE_2D,available[Math.min(available.length-1,index+1)]);
        gl!.uniform1f(mixLocation,phase-index);gl!.drawArrays(gl!.TRIANGLE_STRIP,0,4);
        if(!reduced)canvas.style.transform=`translate(${(smoothed-.5)*-16}px,${Math.sin(now*.0004)*2}px) scale(1.025)`;
      }
      raf=requestAnimationFrame(draw);
    };
    raf=requestAnimationFrame(draw);
    return()=>{disposed=true;cancelAnimationFrame(raf);window.removeEventListener('pointermove',point);observer.disconnect();video.pause();video.removeAttribute('src');video.load();still.onload=null;for(const item of textures)gl.deleteTexture(item);if(stillTexture)gl.deleteTexture(stillTexture);gl.deleteBuffer(buffer);gl.deleteProgram(program);for(const item of shaders)gl.deleteShader(item);};
  },[]);
  return <div className={`lp-grass ${ready?'is-ready':''}`} aria-hidden="true"><div className="lp-grass-fallback"/><canvas ref={canvasRef}/></div>;
}
