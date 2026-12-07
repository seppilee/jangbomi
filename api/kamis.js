// Vercel serverless function: KAMIS latest retail/wholesale price list
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
  const certKey = process.env.KAMIS_API_KEY;
  const certId = process.env.KAMIS_CERT_ID;
  if (!certKey || !certId) {
    return res.status(503).json({ ok: false, error: 'KAMIS_API_KEY 또는 KAMIS_CERT_ID 환경변수가 없습니다.' });
  }
  try {
    const url = new URL('https://www.kamis.or.kr/service/price/xml.do');
    url.search = new URLSearchParams({
      action: 'dailySalesList',
      p_cert_key: certKey,
      p_cert_id: certId,
      p_returntype: 'json'
    }).toString();
    const upstream = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!upstream.ok) throw new Error('KAMIS HTTP ' + upstream.status);
    const raw = await upstream.json();
    const root = raw?.data ?? raw;
    const condition = root?.condition ?? raw?.condition;
    const code = String(condition?.result_code ?? root?.result_code ?? raw?.result_code ?? '');
    if (code && code !== '000') {
      return res.status(502).json({ ok: false, error: condition?.result_msg || condition?.msg || 'KAMIS 응답 오류', code });
    }
    const rows = root?.price ?? root?.item ?? raw?.price ?? raw?.item ?? [];
    const list = (Array.isArray(rows) ? rows : rows ? [rows] : []).map(x => ({
      name: x.productName || x.item_name || x.item || '',
      unit: x.unit || '',
      date: x.day1 || x.lastest_date || '',
      price: x.dpr1 || x.price || '',
      previousPrice: x.dpr2 || '',
      direction: x.direction || '',
      changeRate: x.value || ''
    })).filter(x => x.name && x.price && x.price !== '-');
    return res.status(200).json({ ok: true, source: 'KAMIS', fetchedAt: new Date().toISOString(), count: list.length, items: list });
  } catch (error) {
    return res.status(502).json({ ok: false, error: 'KAMIS 가격 조회 실패', detail: error.message });
  }
};
