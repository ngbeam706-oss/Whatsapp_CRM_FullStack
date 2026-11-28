// "Came from" (docs/progress/ad-source-in-chat.md, S2): which ad, ad set and campaign brought a chat, with a link
// to the ad. Data from POST /api/inbox/ad-source (server/adSource.cjs; the number goes in the body, not the
// address). Agents get names + the ad's public link; managers also Ads Manager and the ad results.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { BarChart3, ExternalLink, Image as ImageIcon, Megaphone } from 'lucide-react';
import { api } from './broadcastUtils';
import { BUTTON, CreatedInCrmBadge, LoadError, Modal, SkeletonRows } from './ui';

export interface AdTouch {
  adId: string; at: string | null; headline: string | null;
  adName: string | null; adsetName: string | null; campaignName: string | null; inAccount: boolean;
  platform: 'facebook' | 'instagram' | null; adUrl: string | null; picture: string | null; createdInCrm: boolean;
  adsManagerUrl?: string;
}
export interface AdSource { first: AdTouch | null; latest: AdTouch | null; adsResults: boolean }

/** Contact fields that say whether the chat came from an ad at all. */
interface AdFields { phone: string; first_ad_id?: string | null; last_ad_id?: string | null; last_ad_headline?: string | null }
const hasAd = (c: AdFields) => !!(c.first_ad_id || c.last_ad_id);

/** The chat's ad source, loaded once per chat (kept 10 minutes; no polling). */
function useAdSource(c: AdFields) {
  return useQuery<{ source: AdSource | null }, Error>({
    queryKey: ['ad-source', c.phone],
    queryFn: () => api<{ source: AdSource | null }>('/api/inbox/ad-source', { method: 'POST', body: { phone: c.phone } }),
    enabled: hasAd(c),
    staleTime: 10 * 60000,
  });
}

const platformName = (p: AdTouch['platform']) => (p === 'instagram' ? 'Instagram ad' : p === 'facebook' ? 'Facebook ad' : 'Ad');
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
/** What to call an ad in one line: its name in Meta, else the headline people saw, else its id. */
const adTitle = (t: AdTouch) => t.adName || (t.headline ? `“${t.headline}”` : `Ad ${t.adId}`);

function TouchView({ t, label }: { t: AdTouch; label: string }) {
  const [pictureOk, setPictureOk] = useState(true);
  return (
    <div className="space-y-1.5" data-testid="ad-touch">
      <div className="text-xs text-slate-500">{label} · {platformName(t.platform)}{t.at ? ` · ${day(t.at)}` : ''}</div>
      <div className="flex gap-2.5">
        <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 flex-shrink-0 flex items-center justify-center text-slate-400">
          {t.picture && pictureOk
            ? <img src={t.picture} alt="" referrerPolicy="no-referrer" loading="lazy" className="w-full h-full object-cover" onError={() => setPictureOk(false)} />
            : <ImageIcon className="w-5 h-5" aria-hidden="true" />}
        </div>
        <div className="min-w-0 text-xs space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-800 break-words">{adTitle(t)}</span>
            {t.createdInCrm && <CreatedInCrmBadge />}
          </div>
          {t.adName && t.headline && <div className="text-slate-500 break-words">Headline: “{t.headline}”</div>}
          {t.adsetName && <div className="text-slate-600 break-words"><span className="text-slate-400">Ad set:</span> {t.adsetName}</div>}
          {t.campaignName && <div className="text-slate-600 break-words"><span className="text-slate-400">Campaign:</span> {t.campaignName}</div>}
          {!t.inAccount && <div className="text-slate-400">Campaign not known: this ad isn&apos;t in the ad account connected here.</div>}
        </div>
      </div>
      {(t.adUrl || t.adsManagerUrl) && (
        <div className="flex flex-wrap gap-1.5">
          {t.adUrl && <a href={t.adUrl} target="_blank" rel="noopener noreferrer" className={BUTTON.secondary}><ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> View the ad</a>}
          {t.adsManagerUrl && <a href={t.adsManagerUrl} target="_blank" rel="noopener noreferrer" className={BUTTON.quiet}><ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Ads Manager</a>}
        </div>
      )}
    </div>
  );
}

/** The "Came from" card: first ad and (when different) the latest ad. Nothing for chats that didn't come from an ad. */
export function AdSourceCard({ contact, inDialog = false }: { contact: AdFields; inDialog?: boolean }) {
  const q = useAdSource(contact);
  const { pathname } = useLocation();
  if (!hasAd(contact)) return null;
  const area = pathname.split('/')[1];
  const s = q.data?.source;
  const resultsPath = s?.adsResults && ['admin', 'manager'].includes(area) ? `/${area}/ads/results` : null;
  return (
    <section className={`space-y-3 ${inDialog ? '' : 'border-t border-slate-100 pt-3'}`} data-testid="ad-source" aria-label="Came from an ad">
      {!inDialog && <h4 className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"><Megaphone className="w-3.5 h-3.5 text-wa-teal" aria-hidden="true" /> Came from an ad</h4>}
      {q.isPending ? <SkeletonRows rows={2} label="Loading the ad" />
        : q.isError ? <LoadError error={q.error.message} onRetry={() => q.refetch()} />
          : !s?.first && !s?.latest ? <p className="text-xs text-slate-500">No ad details saved for this chat.</p>
            : (
              <>
                {s.first && <TouchView t={s.first} label={s.latest ? 'First ad' : 'Ad'} />}
                {s.latest && <TouchView t={s.latest} label="Latest ad" />}
                {resultsPath && <Link to={resultsPath} className={`${BUTTON.quiet} !px-0`}><BarChart3 className="w-3.5 h-3.5" aria-hidden="true" /> See the ad results</Link>}
              </>
            )}
    </section>
  );
}

/** Chat header chip: "Facebook ad · <campaign or ad>"; opens the same card in a window (works on phones too). */
export function AdSourceChip({ contact }: { contact: AdFields }) {
  const [open, setOpen] = useState(false);
  const q = useAdSource(contact);
  if (!hasAd(contact)) return null;
  const s = q.data?.source;
  const t = s?.latest || s?.first || null;
  const what = t ? (t.campaignName || adTitle(t)) : contact.last_ad_headline ? `“${contact.last_ad_headline}”` : 'an ad';
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid="ad-source-chip"
        className="inline-flex max-w-full items-center gap-1 align-middle font-sans text-xs px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-800 hover:bg-sky-100 cursor-pointer"
        title="Which ad brought this chat" aria-label={`Came from ${t ? platformName(t.platform) : 'an ad'}: ${what}. Show the ad`}>
        <Megaphone className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
        <span className="truncate">{t ? platformName(t.platform) : 'From ad'} · {what}</span>
      </button>
      {open && (
        <Modal title="Where this chat came from" onClose={() => setOpen(false)}>
          <AdSourceCard contact={contact} inDialog />
        </Modal>
      )}
    </>
  );
}
