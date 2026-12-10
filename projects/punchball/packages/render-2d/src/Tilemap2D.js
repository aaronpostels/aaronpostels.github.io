// Tilemap draw for the 2D renderer: every non-zero cell of every TileMap becomes one instance of the quad mesh.
// The instances are drawn in chunks, so a large map is never one oversized instanced draw.

// Instances per draw call. The quad is cheap, so the cap bounds one draw's size rather than tuning for speed.
export const TILE_CHUNK = 4096;

                                   
                                                      
 

                                  
              
                              
                                            
 

                          
                  
                
 

                            
                
                
 

/**
 * Counts the drawable cells (non-zero) across all tilemap views.
 */
export function countTileInstances(world                  , tmViews                            )         {
  let count = 0;
  for (let i = 0; i < tmViews.length; i++) {
    const view = tmViews[i];
    for (let j = 0; j < view.len; j++) {
      const tiles = world.getTileMapData(view.entities[j * 2]);
      for (let k = 0; k < tiles.length; k++) { if (tiles[k] > 0) count++; }
    }
  }
  return count;
}

/**
 * Writes one transform (6 floats) and one material (9 floats) per non-zero cell, in view order then cell order.
 * A cell's value v picks atlas frame (v - 1), wrapped to the atlas's frame count, so 1 is the first frame. The material
 * holds the frame in its tex_id slot and the atlas grid (columns, rows: TileMap indices 1 and 2, 0 means one frame) in
 * its uv_rect slots. The tile shader turns those into the frame's uv rect.
 */
export function fillTileInstances(
  world                  ,
  tmViews                            ,
  transformData              ,
  materialData              ,
)            {
  let tileOffset = 0;
  const runs            = [];
  for (let i = 0; i < tmViews.length; i++) {
    const view = tmViews[i];
    const tmData = view.arrays["TileMap"];
    const gtData = view.arrays["GlobalTransform2D"];
    for (let j = 0; j < view.len; j++) {
      const entId = view.entities[j * 2];
      const width = tmData[j * 7 + 0];
      const cols = Math.max(1, Math.floor(tmData[j * 7 + 1]));
      const rows = Math.max(1, Math.floor(tmData[j * 7 + 2]));
      const frames = cols * rows;
      const tileSize = tmData[j * 7 + 5];
      const texId = tmData[j * 7 + 6];
      const gtX = gtData[j * 6 + 0];
      const gtY = gtData[j * 6 + 1];
      const gtZ = gtData[j * 6 + 2];
      const tiles = world.getTileMapData(entId);
      const runStart = tileOffset;
      for (let k = 0; k < tiles.length; k++) {
        if (tiles[k] > 0) {
          const col = k % width;
          const row = Math.floor(k / width);
          transformData[tileOffset * 6 + 0] = gtX + col * tileSize;
          transformData[tileOffset * 6 + 1] = gtY + row * tileSize;
          transformData[tileOffset * 6 + 2] = gtZ;
          transformData[tileOffset * 6 + 3] = 0.0;
          transformData[tileOffset * 6 + 4] = tileSize;
          transformData[tileOffset * 6 + 5] = tileSize;
          materialData[tileOffset * 9 + 0] = 1.0;
          materialData[tileOffset * 9 + 1] = 1.0;
          materialData[tileOffset * 9 + 2] = 1.0;
          materialData[tileOffset * 9 + 3] = 1.0;
          materialData[tileOffset * 9 + 4] = (tiles[k] - 1) % frames;
          materialData[tileOffset * 9 + 5] = cols;
          materialData[tileOffset * 9 + 6] = rows;
          materialData[tileOffset * 9 + 7] = 0.0;
          materialData[tileOffset * 9 + 8] = 0.0;
          tileOffset++;
        }
      }
      if (tileOffset > runStart) {
        const last = runs[runs.length - 1];
        if (last && last.texture === texId) last.count += tileOffset - runStart;
        else runs.push({ texture: texId, count: tileOffset - runStart });
      }
    }
  }
  return runs;
}

/**
 * Splits count instances into draw calls of at most chunk instances each.
 */
export function tileChunks(count        , chunk = TILE_CHUNK)              {
  const out              = [];
  for (let first = 0; first < count; first += chunk) out.push({ first, count: Math.min(chunk, count - first) });
  return out;
}
