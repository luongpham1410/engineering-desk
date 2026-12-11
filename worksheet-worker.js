'use strict';
importScripts('/sheetjs-0.20.3.min.js');

let workbook, sheet;

function dimensions(entries, pixels){
  const result=[];
  for(const [index,entry] of Object.entries(entries||[])){
    if(!entry)continue;
    const size=entry.hidden?0:pixels(entry);
    if(Number.isFinite(size))result.push([Number(index),Math.max(0,Math.round(size))]);
  }
  return result;
}

function cellAt(row,col){
  const cell=sheet['!data']?.[row]?.[col];
  if(!cell)return null;
  const text=cell.w ?? (cell.v!=null?XLSX.utils.format_cell(cell):cell.f?`=${cell.f}`:'');
  const fill=cell.s?.patternType==='solid'?cell.s.fgColor:null;
  const color=fill && /^[0-9a-f]{6}$/i.test(fill.rgb)?`#${fill.rgb}`:fill?'#d5d7da':'';
  return [text,cell.t==='n',color];
}

self.onmessage=async({data})=>{
  try{
    if(data.type==='open'){
      const response=await fetch(data.url,{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw new Error(`无法读取此版本原件（${response.status}）`);
      const bytes=new Uint8Array(await response.arrayBuffer());
      // The parser also accepts arbitrary text as CSV. Avoid presenting a damaged workbook as one cell.
      const binary=bytes[0]===0x50&&bytes[1]===0x4b||bytes[0]===0xd0&&bytes[1]===0xcf||bytes[0]===9&&[0,2,4,8].includes(bytes[1]);
      if(!binary&&!/^\s*</.test(new TextDecoder(bytes[0]===255?'utf-16le':bytes[0]===254?'utf-16be':'utf-8').decode(bytes.subarray(0,1024))))throw new Error('文件内容无法识别为 Excel 工作簿');
      workbook=XLSX.read(bytes,{type:'array',dense:true,cellStyles:true,cellHTML:false});
      const sheets=workbook.SheetNames.map((name,index)=>({name,index})).filter(({name,index})=>
        !workbook.Workbook?.Sheets?.[index]?.Hidden && !workbook.Sheets[name]['!type']);
      if(!sheets.length)throw new Error('工作簿中没有可显示的工作表');
      self.postMessage({type:'book',sheets,active:workbook.Workbook?.WBView?.[0]?.activeTab});
    }else if(data.type==='sheet'){
      sheet=workbook.Sheets[workbook.SheetNames[data.index]];
      const ref=sheet['!ref'];
      self.postMessage({type:'layout',index:data.index,range:ref?XLSX.utils.decode_range(ref):null,
        columns:dimensions(sheet['!cols'],c=>c.width!=null?c.width*7:c.wpx),
        rows:dimensions(sheet['!rows'],r=>r.hpt!=null?r.hpt*96/72:r.hpx)});
    }else if(data.type==='cells'){
      const {rows,cols,serial}=data;
      const values=rows.map(r=>cols.map(c=>cellAt(r,c)));
      const merges=(sheet['!merges']||[]).filter(m=>m.s.r<=rows.at(-1)&&m.e.r>=rows[0]&&m.s.c<=cols.at(-1)&&m.e.c>=cols[0]);
      self.postMessage({type:'cells',serial,rows,cols,values,merges:merges.map(m=>({...m,cell:cellAt(m.s.r,m.s.c)}))});
    }
  }catch(error){self.postMessage({type:'error',message:error.message||'工作簿读取失败'});}
};
