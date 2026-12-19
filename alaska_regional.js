
"use strict";
(() => {
  const DEG = Math.PI / 180;
  const CENTER_LON = -150;
  const SCALE = Math.tan(20 * DEG); // normalized radius at 50 degrees north
  const WIDTH = 1000, HEIGHT = 610;
  const views = {
    alaska: {label:"Alaska", bounds:[-.82,.70,.12,1.0472]},
    arctic: {label:"Arctic", bounds:[-.97,.97,-.5917,.5917]}
  };
  const locations = [
    ["Utqiagvik",71.29,-156.79],["Nome",64.50,-165.41],
    ["Fairbanks",64.84,-147.72],["Anchorage",61.22,-149.90],
    ["Bethel",60.79,-161.76],["Juneau",58.30,-134.42],["Adak",51.88,-176.65]
  ];
  const products = [
    ["t","T","Atmospheric temperature profile — available (polynomial NOAA-20 prototype)"],
    ["q","q","Atmospheric water vapor profile — retrieval not available yet"],
    ["tskin","Tskin","Surface skin temperature — retrieval not available yet"],
    ["tpw","TPW","Total precipitable water — retrieval not available yet"],
    ["clw","CLW","Cloud liquid water — retrieval not available yet"],
    ["tcrw","TCRW","Total column rainwater — retrieval not available yet"]
  ];
  const wrapLon = lon => ((lon+180)%360+360)%360-180;

  // True spherical stereographic forward/inverse transform. Both map views
  // are regular rectangles in this projection (not clipped polar circles).
  function forward(lat, lon) {
    const r = Math.tan((90-lat)*DEG/2)/SCALE;
    const a = (lon-CENTER_LON)*DEG;
    return {x:r*Math.sin(a), y:r*Math.cos(a)};
  }
  function inverse(x,y) {
    const r=Math.hypot(x,y);
    const lat=90-2*Math.atan(r*SCALE)/DEG;
    const lon=wrapLon(CENTER_LON+Math.atan2(x,y)/DEG);
    return {lat,lon};
  }
  function toPixel(lat,lon,v) {
    const p=forward(lat,lon),[x0,x1,y0,y1]=v.bounds;
    return {x:(p.x-x0)/(x1-x0)*WIDTH,y:(p.y-y0)/(y1-y0)*HEIGHT};
  }
  function fromPixel(x,y,v) {
    const [x0,x1,y0,y1]=v.bounds;
    return inverse(x0+x/WIDTH*(x1-x0),y0+y/HEIGHT*(y1-y0));
  }
  function lookup(w,h,v) {
    const out=new Int32Array(WIDTH*HEIGHT);
    // Sample the existing equirectangular PNG without interpolating values.
    // All original map data colors and coastlines are retained.
    for(let y=0;y<HEIGHT;y++) for(let x=0;x<WIDTH;x++){
      const p=fromPixel(x+.5,y+.5,v);
      const sx=Math.max(0,Math.min(w-1,Math.floor((p.lon+180)/360*w)));
      const sy=Math.max(0,Math.min(h-1,Math.floor((90-p.lat)/180*h)));
      out[y*WIDTH+x]=(sy*w+sx)*4;
    }
    return out;
  }

  function addProducts() {
    const group=document.getElementById("var");
    if(!group)return;
    group.classList.add("proposal-products");
    group.setAttribute("aria-label","ATMS direct broadcast products");
    for(const [key,label,description] of products) {
      let b=Array.from(group.querySelectorAll("button")).find(e=>e.dataset.v===key);
      if(!b){b=document.createElement("button");b.type="button";b.dataset.v=key;group.append(b);}
      b.textContent=label;
      b.title=description;
      b.setAttribute("aria-label",description);
      b.classList.add("proposal-product");
      if(key!=="t"){b.disabled=true;b.classList.add("planned");}
    }
    const note=document.createElement("p");
    note.id="proposal-product-note";
    note.className="hint proposal-product-note";
    note.textContent="Proposal products: T (temperature profile) · q (water vapor profile) · Tskin (skin temperature) · TPW (total precipitable water) · CLW (cloud liquid water) · TCRW (total column rainwater). T is available as a preliminary polynomial retrieval; the five other products await compatible retrieval models.";
    // Keep the original controls row intact.
    const controls=group.closest("section")||group.parentElement;
    controls.insertAdjacentElement("afterend",note);
  }

  function setup() {
    const img=document.getElementById("map"),wrap=document.getElementById("map-wrap");
    const oldMarker=document.getElementById("marker");
    if(!img||!wrap||!oldMarker||document.getElementById("regional-map"))return;
    addProducts();
    let region="alaska";
    let pixelIndices=null,indexKey="";
    const bar=document.createElement("div");
    bar.className="regional-map-bar";
    const name=document.createElement("span");name.className="regional-map-title";name.textContent="Map extent";
    const buttons=document.createElement("div");buttons.className="seg";
    for(const [key,v] of Object.entries(views)){
      const b=document.createElement("button");b.type="button";b.textContent=v.label;b.dataset.region=key;
      b.classList.toggle("on",key===region);b.setAttribute("aria-pressed",String(key===region));
      b.onclick=()=>{region=key;indexKey="";for(const x of buttons.querySelectorAll("button")){
        x.classList.toggle("on",x.dataset.region===key);x.setAttribute("aria-pressed",String(x.dataset.region===key));
      }draw();};
      buttons.append(b);
    }
    bar.append(name,buttons);
    wrap.insertAdjacentElement("beforebegin",bar);

    const canvas=document.createElement("canvas");
    canvas.id="regional-map";canvas.width=WIDTH;canvas.height=HEIGHT;
    canvas.setAttribute("aria-label","Rectangular Alaska and Arctic stereographic map. Click to select a sounding.");
    const pin=document.createElement("div");
    pin.id="regional-marker";pin.hidden=true;
    pin.setAttribute("aria-hidden","true");
    const status=document.createElement("span");status.id="regional-selection-note";status.className="hint";
    const note=document.createElement("p");note.className="hint regional-map-note";
    note.textContent="Regional stereographic view (150°W central longitude). Click a location for its sounding; statistics retain full GINA coverage, not just the cropped viewport.";
    note.append(document.createElement("br"),status);

    wrap.classList.add("alaska-regional-wrap");
    img.loading="eager"; // hidden source image continues to load
    wrap.append(canvas,pin);
    // Retain the old global image and marker as hidden data/selection sources.
    img.setAttribute("aria-hidden","true");
    wrap.insertAdjacentElement("afterend",note);

    const tmp=document.createElement("canvas");
    const sourceCtx=tmp.getContext("2d",{willReadFrequently:true});
    const ctx=canvas.getContext("2d");

    function syncMarker() {
      if(typeof S==="undefined"||typeof INDEX==="undefined"||!INDEX||
         S.lat===null||S.lon===null||!Number.isFinite(S.lat)||!Number.isFinite(S.lon)){
        pin.hidden=true;status.textContent="";return;
      }
      const c=INDEX.cell_deg;
      const lat=Math.floor(S.lat/c)*c+c/2,lon=Math.floor(S.lon/c)*c+c/2;
      const p=toPixel(lat,lon,views[region]);
      const visible=p.x>=0&&p.x<=WIDTH&&p.y>=0&&p.y<=HEIGHT;
      pin.hidden=!visible;
      status.textContent=visible?"":"Selected sounding lies outside the displayed map extent.";
      if(visible){pin.style.left=(100*p.x/WIDTH)+"%";pin.style.top=(100*p.y/HEIGHT)+"%";}
    }

    function drawGrid(v) {
      // Subtle geographic grid, rendered in the same projection as pixels.
      ctx.save();
      ctx.strokeStyle="rgba(60,102,115,.26)";ctx.lineWidth=.9;
      for(let lat=40;lat<=80;lat+=10){
        ctx.beginPath();
        for(let lon=-180;lon<=180;lon+=2){const p=toPixel(lat,lon,v);lon===-180?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y);}
        ctx.stroke();
      }
      for(let lon=-180;lon<180;lon+=30){
        ctx.beginPath();
        for(let lat=25;lat<=90;lat+=1){const p=toPixel(lat,lon,v);lat===25?ctx.moveTo(p.x,p.y):ctx.lineTo(p.x,p.y);}
        ctx.stroke();
      }
      if(region==="alaska"){
        ctx.font="600 12px Arial, sans-serif";ctx.textBaseline="middle";
        for(const [label,lat,lon] of locations){
          const p=toPixel(lat,lon,v);
          if(p.x<5||p.x>WIDTH-5||p.y<5||p.y>HEIGHT-5)continue;
          ctx.beginPath();ctx.arc(p.x,p.y,2.5,0,2*Math.PI);ctx.fillStyle="#28393f";ctx.fill();
          ctx.strokeStyle="white";ctx.lineWidth=3;ctx.strokeText(label,p.x+6,p.y-6);
          ctx.fillStyle="#28393f";ctx.fillText(label,p.x+6,p.y-6);
        }
      }
      ctx.restore();
    }

    function draw() {
      if(!img.complete||!img.naturalWidth||!img.naturalHeight||!img.getAttribute("src"))return;
      const w=img.naturalWidth,h=img.naturalHeight;
      if(Math.abs(w/h-2)>.001){status.textContent="Map unavailable: expected the original unpadded 2:1 global image.";return;}
      const key=region+":"+w+"x"+h;
      if(key!==indexKey){pixelIndices=lookup(w,h,views[region]);indexKey=key;}
      tmp.width=w;tmp.height=h;sourceCtx.drawImage(img,0,0);
      const source=sourceCtx.getImageData(0,0,w,h).data;
      const output=ctx.createImageData(WIDTH,HEIGHT);
      for(let i=0;i<pixelIndices.length;i++){
        const j=pixelIndices[i],k=i*4;
        output.data[k]=source[j];output.data[k+1]=source[j+1];
        output.data[k+2]=source[j+2];output.data[k+3]=255;
      }
      ctx.putImageData(output,0,0);drawGrid(views[region]);syncMarker();
    }
    canvas.addEventListener("click",e=>{
      // Bypass the original global map click handler on the parent.
      e.stopPropagation();
      const rect=canvas.getBoundingClientRect();
      const x=(e.clientX-rect.left)/rect.width*WIDTH,y=(e.clientY-rect.top)/rect.height*HEIGHT;
      if(x<0||x>WIDTH||y<0||y>HEIGHT)return;
      const p=fromPixel(x,y,views[region]);
      if(typeof INDEX!=="undefined"&&INDEX&&typeof pick==="function"){
        pick(p.lat,p.lon);syncMarker();
      }
    });
    img.addEventListener("load",draw);
    new MutationObserver(syncMarker).observe(oldMarker,{attributes:true,attributeFilter:["style","hidden"]});
    draw();syncMarker();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",setup);
  else setup();
})();
