"use client";

import {
  BarChart2, Bookmark, Globe2, Heart, MessageCircle, MessageSquare, MoreHorizontal, Repeat2, Send, Share, Share2, ThumbsUp, X as XIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import Preview from "./Preview";
import { fetchJson, type RenderSpec, type Size } from "@/lib/client";

/** The active brand as an account in the mock feeds: display name, @handle / username and avatar (its mark or logo). */
type Account = { name: string; handle: string; user: string; avatar?: string };
type BrandsResponse = { active: string; brands: { id: string; name: string; logo: { main?: string; mark?: string } }[] };

const FALLBACK: Account = { name: "Your Brand", handle: "@yourbrand", user: "yourbrand" };
let accountReq: Promise<Account> | null = null;

function loadAccount(): Promise<Account> {
  accountReq ??= fetchJson<BrandsResponse>("/api/brands")
    .then((r) => {
      const b = r.brands.find((x) => x.id === r.active) ?? r.brands[0];
      if (!b) return FALLBACK;
      const user = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "") || FALLBACK.user;
      const logo = b.logo?.mark ?? b.logo?.main;
      return { name: b.name, handle: `@${user}`, user, avatar: logo ? `/assets/${logo}` : undefined };
    })
    .catch(() => {
      accountReq = null; // try again next time
      return FALLBACK;
    });
  return accountReq;
}

function useAccount(): Account {
  const [account, setAccount] = useState<Account>(FALLBACK);
  useEffect(() => {
    let alive = true;
    loadAccount().then((a) => alive && setAccount(a));
    return () => {
      alive = false;
    };
  }, []);
  return account;
}

export const CAPTION_LIMITS: Record<string, number> = { LinkedIn: 3000, X: 280, Instagram: 2200, Facebook: 63206 };

/** Shows the graphic the way it appears in each network's feed (or as a Story for story-shaped sizes). */
export default function SocialPreview({ spec, size, storySize, caption }: { spec: RenderSpec; size: Size; storySize?: Size; caption: string }) {
  const account = useAccount();
  const isStory = size.width / size.height < 0.7;
  const img = (s: Size, cls = "") => <Preview spec={{ ...spec, sizeId: s.id }} size={s} className={cls} />;

  if (isStory) {
    return (
      <>
      <p className="mb-4 max-w-2xl rounded-lg bg-blue-50 px-3 py-2 text-xs text-slate-700">
        In Stories the app covers roughly the top 14% (profile, progress bar) and bottom 20% (reply bar) of the image. Keep key text and the logo out of those areas.
      </p>
      <div className="flex flex-wrap gap-8">
        <Platform name="Instagram Story">
          <StoryFrame kind="instagram" account={account}>{img(size)}</StoryFrame>
        </Platform>
        <Platform name="Facebook Story">
          <StoryFrame kind="facebook" account={account}>{img(size)}</StoryFrame>
        </Platform>
      </div>
      </>
    );
  }

  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-6">
        <Platform name="LinkedIn" note={count(caption, "LinkedIn")}>
          <Card>
            <div className="flex gap-2.5 p-3 pb-2">
              <Avatar account={account} square />
              <div className="min-w-0 text-xs leading-4">
                <b className="block text-[13px] text-slate-900">{account.name}</b>
                <span className="block text-slate-500">1,204 followers</span>
                <span className="flex items-center gap-1 text-slate-500">Now · <Globe2 size={11} /></span>
              </div>
              <MoreHorizontal size={18} className="ml-auto text-slate-500" />
            </div>
            <Caption text={caption} lines={3} className="px-3 pb-2 text-[13px] text-slate-800" />
            {img(size)}
            <div className="flex items-center gap-1 border-b border-slate-100 px-3 py-1.5 text-[11px] text-slate-500">
              <span className="flex -space-x-1">
                <span className="grid h-4 w-4 place-items-center rounded-full bg-[#378fe9] text-white"><ThumbsUp size={9} /></span>
                <span className="grid h-4 w-4 place-items-center rounded-full bg-[#df704d] text-white"><Heart size={9} /></span>
              </span>
              128 · 14 comments
            </div>
            <Actions items={[[ThumbsUp, "Like"], [MessageSquare, "Comment"], [Repeat2, "Repost"], [Send, "Send"]]} />
          </Card>
        </Platform>

        <Platform name="X" note={count(caption, "X")}>
          <Card className="p-3">
            <div className="flex gap-2.5">
              <Avatar account={account} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] leading-5">
                  <b className="text-slate-900">{account.name}</b> <span className="text-slate-500">{account.handle} · now</span>
                </div>
                <Caption text={caption} className="mb-2 text-[13px] leading-5 text-slate-900" />
                <div className="overflow-hidden rounded-2xl border border-slate-200">{img(size)}</div>
                <div className="mt-2 flex justify-between pr-4 text-slate-500">
                  {[MessageCircle, Repeat2, Heart, BarChart2, Share].map((I, i) => <I key={i} size={16} />)}
                </div>
              </div>
            </div>
          </Card>
        </Platform>

        <Platform name="Instagram" note={count(caption, "Instagram")}>
          <Card>
            <div className="flex items-center gap-2.5 px-3 py-2">
              <span className="rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 p-[2px]">
                <span className="block rounded-full bg-white p-[2px]"><Avatar account={account} small /></span>
              </span>
              <b className="text-[13px] text-slate-900">{account.user}</b>
              <MoreHorizontal size={18} className="ml-auto text-slate-700" />
            </div>
            {img(size)}
            <div className="flex items-center gap-3.5 px-3 pt-2.5 text-slate-900">
              <Heart size={22} /><MessageCircle size={22} /><Send size={22} /><Bookmark size={22} className="ml-auto" />
            </div>
            <div className="px-3 pb-3 pt-1.5 text-[13px] text-slate-900">
              <b className="block text-[13px]">1,024 likes</b>
              <Caption text={caption} lines={2} prefix={<b className="mr-1">{account.user}</b>} />
            </div>
          </Card>
        </Platform>

        <Platform name="Facebook" note={count(caption, "Facebook")}>
          <Card>
            <div className="flex gap-2.5 p-3 pb-2">
              <Avatar account={account} />
              <div className="text-xs leading-4">
                <b className="block text-[13px] text-slate-900">{account.name}</b>
                <span className="flex items-center gap-1 text-slate-500">Just now · <Globe2 size={11} /></span>
              </div>
              <MoreHorizontal size={18} className="ml-auto text-slate-500" />
            </div>
            <Caption text={caption} lines={3} className="px-3 pb-2 text-[13px] text-slate-900" />
            {img(size)}
            <div className="flex justify-between border-b border-slate-100 px-3 py-1.5 text-[11px] text-slate-500">
              <span>👍❤️ 86</span><span>9 comments · 4 shares</span>
            </div>
            <Actions items={[[ThumbsUp, "Like"], [MessageCircle, "Comment"], [Share2, "Share"]]} />
          </Card>
        </Platform>
      </div>
      {storySize && (
        <p className="mt-6 text-xs text-slate-500">Want to see it as a Story? Switch the size to <b>{storySize.label}</b>.</p>
      )}
    </>
  );
}

function count(caption: string, platform: string) {
  const max = CAPTION_LIMITS[platform];
  const n = [...caption].length;
  return <span className={n > max ? "font-semibold text-red-600" : ""}>{n.toLocaleString()} / {max.toLocaleString()}</span>;
}

function Platform({ name, note, children }: { name: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <header className="mb-2 flex items-baseline justify-between">
        <h3 className="text-sm font-bold text-navy">{name}</h3>
        {note && <span className="text-[11px] text-slate-500">{note} characters</span>}
      </header>
      {children}
    </section>
  );
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 ${className}`}>{children}</div>;
}

function Avatar({ account, square, small }: { account: Account; square?: boolean; small?: boolean }) {
  return (
    <span className={`grid shrink-0 place-items-center bg-white ring-1 ring-slate-200 ${small ? "h-7 w-7" : "h-10 w-10"} ${square ? "rounded-md" : "rounded-full"}`}>
      <AvatarImg account={account} className="h-[70%] w-auto" />
    </span>
  );
}

/** The brand's mark, or its initial when it has no logo. */
function AvatarImg({ account, className }: { account: Account; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (account.avatar) return <img src={account.avatar} alt="" className={`${className} max-w-[80%] object-contain`} />;
  return <b className="text-sm text-navy">{account.name.trim().charAt(0).toUpperCase() || "?"}</b>;
}

function Caption({ text, lines, className = "", prefix }: { text: string; lines?: number; className?: string; prefix?: ReactNode }) {
  const [open, setOpen] = useState(false);
  // placeholder until the user writes a caption or clicks "Suggest caption" (captions aren't generated with each design, to save tokens)
  if (!text.trim()) return <p className={`${className} text-slate-400`} title="Sample text: write a caption or click Suggest caption">{prefix}Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore. #hashtag</p>;
  const clamp = lines && !open ? { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical" as const, overflow: "hidden" } : undefined;
  return (
    <div className={className}>
      <p className="whitespace-pre-line" style={clamp}>
        {prefix}
        {text}
      </p>
      {lines && !open && text.split("\n").length + text.length / 60 > lines && (
        <button onClick={() => setOpen(true)} className="text-slate-500 hover:underline">…more</button>
      )}
    </div>
  );
}

function Actions({ items }: { items: [typeof ThumbsUp, string][] }) {
  return (
    <div className="flex justify-around px-1 py-1">
      {items.map(([I, label]) => (
        <span key={label} className="flex items-center gap-1.5 rounded px-2 py-1.5 text-xs font-semibold text-slate-600">
          <I size={16} /> {label}
        </span>
      ))}
    </div>
  );
}

function StoryFrame({ kind, account, children }: { kind: "instagram" | "facebook"; account: Account; children: ReactNode }) {
  return (
    <div className="relative w-[300px] overflow-hidden rounded-[2rem] bg-black p-2 shadow-xl ring-1 ring-slate-800">
      <div className="relative overflow-hidden rounded-[1.6rem]">
        {children}
        <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/45 to-transparent p-3 pb-8">
          <div className="mb-2.5 flex gap-1">
            <span className="h-0.5 flex-1 rounded bg-white" />
            <span className="h-0.5 flex-1 rounded bg-white/40" />
            <span className="h-0.5 flex-1 rounded bg-white/40" />
          </div>
          <div className="flex items-center gap-2 text-white">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-white">
              <AvatarImg account={account} className="h-[70%]" />
            </span>
            <b className="text-xs">{kind === "instagram" ? account.user : account.name}</b>
            <span className="text-xs text-white/70">{kind === "instagram" ? "2h" : "Just now"}</span>
            <MoreHorizontal size={16} className="ml-auto" />
            <XIcon size={18} />
          </div>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/45 to-transparent p-3 pt-8 text-white">
          <span className="flex-1 rounded-full border border-white/70 px-3 py-1.5 text-xs text-white/90">{kind === "instagram" ? "Send message" : "Reply…"}</span>
          {kind === "instagram" ? <Heart size={20} /> : <ThumbsUp size={20} />}
          <Send size={20} />
        </div>
      </div>
    </div>
  );
}
