// CARTO 瓦片同源代理：浏览器只请求本域，瓦片可被 CDN 长缓存。
// 密钥只存在于服务端环境变量里，请求瓦片的浏览器拿不到它。
//
// 底图跟随主题：`?theme=dark` 取 dark_all，其余取 light_all。主题来自查询串而不是
// cookie，这样同一个 URL 的缓存条目永远是同一种底图，CDN 不会把暗色瓦片喂给亮色页面
// （那样页面里唯一的大面积非白元素会变成一块近黑矩形）。
const UPSTREAM = "https://basemaps.cartocdn.com";
const THEMES = { dark: "dark_all", light: "light_all" } as const;
type TileTheme = keyof typeof THEMES;

export const dynamic = "force-dynamic";

function parseTheme(value: string | null): TileTheme {
  return value === "dark" ? "dark" : "light";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ tile: string[] }> },
): Promise<Response> {
  const key = process.env.MAP_TILE_KEY;
  if (!key) throw new Error("MAP_TILE_KEY is not configured");

  const { tile } = await context.params;
  const [z, x, yFile] = tile ?? [];
  const y = yFile?.replace(/\.png$/, "");
  const zoom = Number(z);
  const tileX = Number(x);
  const tileY = Number(y);
  const maxTile = 2 ** zoom;
  if (
    !Number.isInteger(zoom) ||
    !Number.isInteger(tileX) ||
    !Number.isInteger(tileY) ||
    zoom < 0 ||
    zoom > 20 ||
    tileX < 0 ||
    tileY < 0 ||
    tileX >= maxTile ||
    tileY >= maxTile
  ) {
    return new Response("invalid tile coordinate", { status: 400 });
  }

  const theme = parseTheme(new URL(request.url).searchParams.get("theme"));
  const upstream = await fetch(
    `${UPSTREAM}/${THEMES[theme]}/${zoom}/${tileX}/${tileY}.png?key=${key}`,
    {
      headers: { "user-agent": "running-man-tile-proxy/1.0" },
      next: { revalidate: 604800 },
    },
  );
  if (!upstream.ok || !upstream.body) {
    return new Response("tile upstream error", { status: 502 });
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=604800, immutable",
    },
  });
}
