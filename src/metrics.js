// A single, atomic SQL statement per poll, regardless of the number of counters.
// Both the ID and publication time must correspond to a recent delivered post.
// JSON is built from the numeric allow-list, never from the raw request.
const hour=3600000;
export async function metricTargets(e,time){
 const q=e.DB.prepare(`SELECT p.message_id FROM posts p
  WHERE state='sent' AND message_id IS NOT NULL AND updated>=?
  ORDER BY CASE WHEN updated BETWEEN ? AND ? AND NOT EXISTS(
   SELECT 1 FROM post_metrics m WHERE m.post_id=p.id AND m.horizon='24h'
  ) THEN 0 ELSE 1 END, updated DESC LIMIT 60`);
 return (await q.bind(time-168*hour,time-26*hour,time-24*hour).all()).results;
}

export async function ingestMetrics(e,rows,time){
 if(!rows.length)return 0;
 const input=JSON.stringify(rows.map(r=>[r.message_id,r.posted_at,r.views,r.reactions,r.forwards]));
 const result=await e.DB.prepare(`WITH readings AS (
  SELECT json_extract(value,'$[0]') AS mid,json_extract(value,'$[1]') AS stamp,
   json_extract(value,'$[2]') AS views,json_extract(value,'$[3]') AS reactions,
   json_extract(value,'$[4]') AS forwards FROM json_each(?)
 ), matched AS (
  SELECT p.id AS id,r.*,CASE WHEN p.category='audio' THEN 'music'
    WHEN p.photo_file_id IS NOT NULL OR EXISTS(SELECT 1 FROM image_generation i WHERE i.post_id=p.id AND i.state='sent')
    THEN 'photo' ELSE 'text' END AS kind
  FROM posts p JOIN readings r ON p.message_id=r.mid
  WHERE p.state='sent' AND p.updated>=? AND ABS(p.updated-r.stamp)<=600000
 ), horizons(horizon) AS (VALUES ('latest'),('24h'))
 INSERT INTO post_metrics(post_id,horizon,posted_at,observed_at,views,reactions,forwards,kind)
 SELECT id,horizon,stamp,?,views,reactions,forwards,kind FROM matched CROSS JOIN horizons
 WHERE horizon='latest' OR (?-stamp>=86400000 AND ?-stamp<93600000)
 ON CONFLICT(post_id,horizon) DO UPDATE SET
  observed_at=excluded.observed_at,views=excluded.views,reactions=excluded.reactions,
  forwards=excluded.forwards,kind=excluded.kind
 WHERE post_metrics.horizon='latest' AND post_metrics.posted_at=excluded.posted_at
 AND excluded.observed_at>=post_metrics.observed_at
 RETURNING horizon`).bind(input,time-168*hour,time,time,time).all();
 return result.results.filter(r=>r.horizon==='latest').length;
}
