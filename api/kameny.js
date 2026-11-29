export default async function handler(req, res) {
  const BASE_ID = process.env.AIRTABLE_BASE_ID;
  const TOKEN = process.env.AIRTABLE_TOKEN;
  const TABLE_NAME = 'Mista';

  if (!BASE_ID || !TOKEN) {
    return res.status(500).json({ error: 'Chybí AIRTABLE_BASE_ID nebo AIRTABLE_TOKEN ve Vercelu.' });
  }

  const baseUrl = `https://api.airtable.com/v0/${BASE_ID}/${encodeURIComponent(TABLE_NAME)}`;
  const headers = {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': 'application/json',
  };

  // 1. NAČTENÍ VŠECH KAMENŮ (GET)
  if (req.method === 'GET') {
    try {
      let allRecords = [];
      let offset = null;

      do {
        const url = offset ? `${baseUrl}?offset=${offset}` : baseUrl;
        const response = await fetch(url, { headers });
        if (!response.ok) throw new Error(`Airtable chyba: ${response.status}`);
        const data = await response.json();
        allRecords = allRecords.concat(data.records || []);
        offset = data.offset;
      } while (offset);

      const stones = allRecords
        .filter((rec) => rec.fields.Lat && rec.fields.Lng)
        .map((rec) => {
          const f = rec.fields;
          return {
            id: rec.id,
            name: f.Jmeno || 'Bez jména',
            address: f.Adresa || '',
            lat: Number(f.Lat),
            lng: Number(f.Lng),
            bio: f.Popis || '',
            photo: f.Fotka && f.Fotka[0] ? f.Fotka[0].url : '',
            link: f.Odkaz || '',
            lastCleaned: f.PosledniCisteni || '',
          };
        });

      // Uloží data do paměti Vercelu na 30 minut (šetří API limit Airtable)
      res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=60');
      return res.status(200).json(stones);
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // 2. ULOŽENÍ DATA ČIŠTĚNÍ (PATCH)
  if (req.method === 'PATCH') {
    try {
      const { id, lastCleaned } = req.body;
      if (!id || !lastCleaned) {
        return res.status(400).json({ error: 'Chybí ID nebo datum.' });
      }

      const response = await fetch(`${baseUrl}/${id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          fields: { PosledniCisteni: lastCleaned },
        }),
      });

      if (!response.ok) throw new Error(`Airtable zápis selhal: ${response.status}`);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: 'Metoda není povolena.' });
}