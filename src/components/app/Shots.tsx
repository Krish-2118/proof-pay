import { SIZES } from "@/lib/steps";

export interface Shot {
  id: string;
  itemId: string;
  width: number;
}

/** What Chrome saw at each size. Click one to see it in full. */
export function Shots({ shots, itemText, failed }: { shots: Shot[]; itemText: string; failed: boolean }) {
  if (!shots.length) return null;
  return (
    <div style={{ marginTop: 10 }}>
      <div className="shots">
        {SIZES.map(({ name, width }) => {
          const shot = shots.find((s) => s.width === width);
          return (
            shot && (
              <a key={width} href={`/api/screenshots/${shot.id}`} target="_blank" rel="noopener">
                {/* Private to this job, so Next's shared image cache must not hold it. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/screenshots/${shot.id}`} alt={`${itemText}: ${name.toLowerCase()} screen, ${width} px wide`} loading="lazy" />
                <span>
                  {name} · {width} px
                </span>
              </a>
            )
          );
        })}
      </div>
      {failed && <div style={{ marginTop: 6, fontSize: 12.5, opacity: 0.75 }}>A red line marks where the screen ends when a page is too wide.</div>}
    </div>
  );
}
