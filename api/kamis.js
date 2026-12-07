// KAMIS public-data daily wholesale/retail price API (server-side only)
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
  const key = process.env.KAMIS_API_KEY;
  if (!key) return res.status(503).json({ ok:false, error:'KAMIS_API_KEY 환경변수가 없습니다.' });

  const q = req.query || {};
  const itemCode = String(q.itemCode || '');
  const categoryCode = String(q.categoryCode || '');
  if (!/^\\d+$/.test(itemCode) || !/^\\d+$/.test(categoryCode)) {
    return res.status(400).json({
      ok:false,
      error:'KAMIS 품목 코드 매핑이 필요합니다.',
      required:['categoryCode','itemCode'],
      note:'상품명만으로 코드를 추측하지 않습니다. 공식 품목코드표에 매핑한 뒤 조회합니다.'
    });
  }

  const ymd = d => d.toISOString().slice(0,10).replace(/-/g,'');
  const end = /^\\d{8}$/.test(q.to || '') ? q.to : ymd(new Date());
  const startDate = new Date(Date.UTC(Number(end.slice(0,4)),Number(end.slice(4,6))-1,Number(end.slice(6,8))-6));
  const start = /^\\d{8}$/.test(q.from || '') ? q.from : ymd(startDate);
  if (start > end) return res.status(400).json({ok:false,error:'from 날짜가 to보다 늦습니다.'});

  try {
    const params = new URLSearchParams({
      serviceKey: key.includes('%') ? decodeURIComponent(key) : key,
      pageNo: String(Math.max(1, Number(q.pageNo) || 1)),
      numOfRows: '1000',
      returnType: 'JSON',
      'cond[exmn_ymd::GTE]': start,
      'cond[exmn_ymd::LTE]': end,
      'cond[ctgry_cd::EQ]': categoryCode,
      'cond[item_cd::EQ]': itemCode
    });
    const optional = {
      'cond[se_cd::EQ]': q.tradeCode,
      'cond[vrty_cd::EQ]': q.varietyCode,
      'cond[grd_cd::EQ]': q.gradeCode,
      'cond[sgg_cd::EQ]': q.regionCode,
      'cond[mrkt_cd::EQ]': q.marketCode
    };
    for (const [k,v] of Object.entries(optional)) if (v) params.set(k,String(v));
    const url = 'https://apis.data.go.kr/B552845/perDay/price?' + params.toString();
    const upstream = await fetch(url, {headers:{Accept:'application/json'}, signal:AbortSignal.timeout(15000)});
    const text = await upstream.text();
    let raw;
    try { raw = JSON.parse(text); } catch { throw new Error('KAMIS가 JSON이 아닌 응답을 반환했습니다: '+text.slice(0,180)); }
    if (!upstream.ok) throw new Error('KAMIS HTTP '+upstream.status);
    const response = raw.response || raw;
    const header = response.header || {};
    if (String(header.resultCode || '00') !== '00') {
      return res.status(502).json({ok:false,error:header.resultMsg || 'KAMIS 응답 오류',code:header.resultCode});
    }
    const body = response.body || {};
    const rawItems = body.items?.item || body.items || [];
    const rows = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
    const items = rows.map(x=>({
      product:x.item_nm || '',
      variety:x.vrty_nm || '',
      grade:x.grd_nm || '',
      region:x.sgg_nm || '',
      market:x.mrkt_nm || '',
      date:x.exmn_ymd || '',
      price:x.exmn_dd_prc || '',
      unit:x.unit || '',
      unitSize:x.unit_sz || '',
      tradeType:x.se_nm || ''
    }));
    return res.status(200).json({ok:true,source:'한국농수산식품유통공사 KAMIS',from:start,to:end,totalCount:Number(body.totalCount||items.length),count:items.length,items});
  } catch (e) {
    return res.status(502).json({ok:false,error:'KAMIS 가격 조회 실패',detail:e.message});
  }
};
