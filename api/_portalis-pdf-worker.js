const {parentPort,workerData}=require('node:worker_threads');
const {dirname}=require('node:path');
const {LIMITES}=require('./_portalis-config');

(async()=>{
  let pdf,pdfOCR,ocr;
  try {
    const {getDocumentProxy,extractText,getResolvedPDFJS,createIsomorphicCanvasFactory,renderPageAsImage}=await import('unpdf');
    const canvasImport=()=>import('@napi-rs/canvas');
    const options={isEvalSupported:false,maxImageSize:16000000,useSystemFonts:false,disableFontFace:true};
    pdf=await getDocumentProxy(new Uint8Array(workerData),options);
    if(pdf.numPages>LIMITES.pages)throw new Error('pages');
    const result=await extractText(pdf,{mergePages:false});
    const pages=result.text.map(page=>page.replaceAll('\0','').trim());
    if(pages.join('\f').length>LIMITES.caracteres)throw new Error('caracteres');

    for(let index=0;index<pages.length;index++){
      if(pages[index].length>=20)continue;
      const numero=index+1,page=await pdf.getPage(numero);
      const {OPS}=await getResolvedPDFJS();
      const {fnArray}=await page.getOperatorList();
      if(!fnArray.some(op=>op===OPS.paintImageXObject||op===OPS.paintInlineImageXObject||op===OPS.paintImageMaskXObject||
        op===OPS.paintImageXObjectRepeat||op===OPS.paintImageMaskXObjectRepeat||op===OPS.paintInlineImageXObjectGroup||op===OPS.paintImageMaskXObjectGroup))continue;
      if(!ocr){
        parentPort.postMessage({ocr:true});
        const CanvasFactory=await createIsomorphicCanvasFactory(canvasImport);
        pdfOCR=await getDocumentProxy(new Uint8Array(workerData),{...options,CanvasFactory});
        const {createWorker,OEM}=require('tesseract.js');
        const langPath=dirname(require.resolve('@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz'));
        ocr=await createWorker('fra',OEM.LSTM_ONLY,{langPath,cacheMethod:'none',errorHandler:()=>{}});
      }
      const {width,height}=page.getViewport({scale:1});
      const scale=Math.min(3,2200/Math.max(width,height));
      const image=await renderPageAsImage(pdfOCR,numero,{canvasImport,scale});
      const {data}=await ocr.recognize(Buffer.from(image));
      const texte=data.text.replaceAll('\0','').trim();
      if(texte.length>pages[index].length)pages[index]=texte;
      if(pages.join('\f').length>LIMITES.caracteres)throw new Error('caracteres');
    }

    const texte=pages.join('\f');
    if(texte.trim().length<20)throw new Error('sans_texte');
    parentPort.postMessage({pages:pdf.numPages,texte});
  } catch(error) {
    parentPort.postMessage({erreur:error.message});
  } finally {
    await Promise.allSettled([ocr?.terminate(),pdfOCR?.loadingTask.destroy(),pdf?.loadingTask.destroy()]);
  }
})();
