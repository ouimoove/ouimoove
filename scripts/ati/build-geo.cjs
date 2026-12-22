// Makes public/ati/cities.txt and world.txt. Not part of the app build. To refresh:
//   in an empty folder: npm i all-the-cities world-atlas topojson-client d3-geo@3
//   then run this file from that folder, with the output folder as argument.
// Cities: GeoNames (CC BY 4.0). Borders: Natural Earth (public domain).
const fs=require('fs'),all=require('all-the-cities'),topo=require('topojson-client'),d3=require('d3-geo'),out=process.argv[2];
const near=new Set('TG GH BJ BF CI NE NG SN ML GN LR SL GM GW CM GA CG CD'.split(' '));
const keep=all.filter(c=>c.population>=15000||near.has(c.country)||(c.population>=5000&&['FR','BE','CH','CA','DE'].includes(c.country))||(c.population>=8000&&c.country==='US'));
// towns the source leaves out, from public coordinates
const extra=[['Kpalimé','TG',6.9,.633,75],['Aného','TG',6.228,1.597,48],['Tsévié','TG',6.426,1.213,55],['Atakpamé','TG',7.533,1.133,80],['Sokodé','TG',8.983,1.133,118],['Kara','TG',9.551,1.186,95],['Dapaong','TG',10.862,.207,58],['Tabligbo','TG',6.583,1.5,22],['Notsé','TG',6.95,1.167,35],['Vogan','TG',6.333,1.533,20],['Badou','TG',7.583,.6,24],['Bassar','TG',9.25,.783,60],['Mango','TG',10.359,.471,40],['Agbodrafo','TG',6.2,1.483,8],['Kévé','TG',6.425,.924,8],['Kpémé','TG',6.21,1.52,5],['Aflao','GH',6.12,1.193,66],['Ho','GH',6.6,.47,96],['Keta','GH',5.917,.988,23],['Hohoe','GH',7.151,.474,56]];
const by={};const add=(cc,n,la,lo,p,ad)=>((by[cc]??=new Map()).set(n+'|'+la.toFixed(1)+'|'+lo.toFixed(1),[n,+la.toFixed(2),+lo.toFixed(2),Math.max(1,Math.round(p)),ad]));
for(const c of keep)add(c.country,c.name,c.loc.coordinates[1],c.loc.coordinates[0],c.population/1000,c.country==='US'?c.adminCode:'');
for(const[n,cc,la,lo,p]of extra){const have=[...by[cc].values()].find(x=>x[0].normalize('NFD').replace(/[^a-z]/gi,'').toLowerCase()===n.normalize('NFD').replace(/[^a-z]/gi,'').toLowerCase());if(have)console.log('have',n);else add(cc,n,la,lo,p,'')}
const mid={};for(const c of all){const m=mid[c.country]??=[0,0,0],w=c.population+1;m[0]+=c.loc.coordinates[1]*w;m[1]+=c.loc.coordinates[0]*w;m[2]+=w}
let s='';for(const cc of Object.keys(mid).sort()){const m=mid[cc];s+=`#${cc}|${(m[0]/m[2]).toFixed(2)}|${(m[1]/m[2]).toFixed(2)}\n`;for(const r of [...(by[cc]?.values()||[])].sort((a,b)=>b[3]-a[3]))s+=r.join('|').replace(/\|$/,'')+'\n'}
fs.writeFileSync(out+'/cities.txt',s);
const w=JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-50m.json'));const o=w.objects.countries;o.geometries=o.geometries.filter(g=>g.id!=='010');
const K=1000/(Math.PI*.8707);const path=d3.geoPath(d3.geoNaturalEarth1().scale(K).translate([1000,500]).precision(.3));
const r=p=>{let o='',X=0,Y=0,first;for(const[,c,x,y]of p.matchAll(/([MLZ])(?:(-?[\d.]+),(-?[\d.]+))?/g)){if(c==='Z'){o+='z';[X,Y]=first;continue}const a=Math.round(x*10),d=Math.round(y*10);const dx=a-X,dy=d-Y;if(c==='L'&&!dx&&!dy)continue;const f=n=>String(n/10).replace(/^(-?)0\./,'$1.');const s=f(dx)+(dy<0?'':' ')+f(dy);o+=c==='M'?'m'+s:'l'+s;X=a;Y=d;if(c==='M')first=[X,Y]}return o};
fs.writeFileSync(out+'/world.txt',r(path(topo.merge(w,o.geometries)))+'\n'+r(path(topo.mesh(w,o,(a,b)=>a!==b))));
const pr=d3.geoNaturalEarth1().scale(K).translate([1000,500]);console.log('lome',pr([1.22,6.13]),'chicago',pr([-87.65,41.85]),'sydney',pr([151.2,-33.87]));
