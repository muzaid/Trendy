import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { ProductCard } from "@/components/product/product-card";
import { TrackView } from "@/components/product/track-view";
import { VideoTile } from "@/components/video/video-tile";
import { serverApi, ServerApiError } from "@/lib/server";
import type { ProductDto, VideoDto } from "@/lib/types";
import { TranslateToggle } from "@/components/i18n/translate";
import { AffiliateNotice } from "@/components/product/affiliate-notice";
import { BuyPanel } from "./buy-panel";
import { Gallery } from "./gallery";

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return await serverApi<{ product: ProductDto; videos: VideoDto[]; preview?: boolean }>(`/products/${id}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { product } = await load((await params).id);
  return { title: `${product.title} · ${product.business.name}`, description: product.description.slice(0, 160) };
}

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aff?: string }> }) {
  const { id } = await params;
  const { aff } = await searchParams;
  const { product: p, videos, preview } = await load(id);
  const [related, similar] = preview ? [{ data: [] as ProductDto[] }, { data: [] as ProductDto[] }] : await Promise.all([
    serverApi<{ data: ProductDto[] }>(`/products/${id}/related`),
    serverApi<{ data: ProductDto[] }>(`/products/${id}/similar`).catch(() => ({ data: [] as ProductDto[] })),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      {!preview && <TrackView url={`/api/v1/products/${p.id}/views`} body={{ source: "page" }} />}
      {preview && <Alert kind="warning" title="Private preview" className="mb-6">This product isn&apos;t public yet ({p.status}{p.policyStatus && p.policyStatus !== "approved" ? `, ${p.policyStatus.replace("_", " ")}` : ""}). Only your team can see this page.</Alert>}
      {!preview && <AffiliateNotice code={aff ?? null} businessId={p.business.id} businessName={p.business.name} />}
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-ink-400">
        <Link href={`/b/${p.business.slug}`} className="hover:text-white">{p.business.name}</Link> <span aria-hidden>/</span>{" "}
        <Link href={`/b/${p.business.slug}?tab=shop`} className="hover:text-white">Shop</Link>
      </nav>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Gallery images={p.images} title={p.title} />
        <div>
          <Link href={`/b/${p.business.slug}`} className="inline-flex items-center gap-2 text-sm text-ink-300 hover:text-white">
            <Avatar name={p.business.name} src={p.business.logoUrl} size={28} square />
            {p.business.name}<VerificationBadge status={p.business.verificationStatus} compact />
          </Link>
          <h1 className="mt-3 font-display text-3xl font-bold text-balance sm:text-4xl">{p.title}</h1>
          <BuyPanel product={p} preview={!!preview} />
          {p.description && (
            <section className="mt-8 border-t border-white/10 pt-6">
              <h2 className="font-display text-lg font-semibold">About this {p.kind === "service" ? "service" : "product"}</h2>
              <p className="mt-2 leading-relaxed whitespace-pre-line text-ink-200">{p.description}</p>
              <TranslateToggle sourceType="product_description" sourceId={p.id} className="mt-2" />
            </section>
          )}
          <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-white/10 pt-6 text-sm sm:grid-cols-2">
            {p.kind !== "service" && <><div><dt className="text-ink-400">Delivery</dt><dd className="mt-0.5 text-ink-100">{p.deliveryEstimate ?? "See merchant site"}</dd></div>
            <div><dt className="text-ink-400">Returns</dt><dd className="mt-0.5 text-ink-100">{p.returnsPolicy ?? "See merchant site"}</dd></div></>}
            <div className="sm:col-span-2"><dt className="text-ink-400">Sold by</dt><dd className="mt-0.5 text-ink-100">{p.business.name}. {p.kind === "service" ? "You arrange and pay for this service directly with the business" : "You'll complete your purchase on their website"}; VYBE doesn&apos;t process payment for this item.</dd></div>
          </dl>
          <p className="mt-6 text-sm text-ink-400">
            Problem with an {p.kind === "service" ? "appointment" : "order"} from {p.business.name}?{" "}
            <Link href={`/support?new=${p.kind === "service" ? "booking" : "order"}&product=${p.id}&title=${encodeURIComponent(p.title)}`} className="font-semibold text-ink-100 underline hover:text-white">Report a problem</Link>
          </p>
        </div>
      </div>

      {videos.length > 0 && (
        <section aria-labelledby="seen" className="mt-14">
          <h2 id="seen" className="mb-4 font-display text-xl font-semibold">Seen in videos</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">{videos.map((v) => <VideoTile key={v.id} video={v} showAuthor={false} />)}</div>
        </section>
      )}
      {related.data.length > 0 && (
        <section aria-labelledby="rel" className="mt-14">
          <h2 id="rel" className="mb-4 font-display text-xl font-semibold">You might also like</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{related.data.map((r) => <ProductCard key={r.id} product={r} />)}</div>
        </section>
      )}
      {similar.data.length > 0 && (
        <section aria-labelledby="similar" className="mt-14">
          <h2 id="similar" className="mb-1 font-display text-xl font-semibold">Similar from other businesses</h2>
          <p className="mb-4 text-sm text-ink-400">Comparable {p.kind === "service" ? "services" : "products"} in the same category. Not sponsored.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{similar.data.map((r) => <ProductCard key={r.id} product={r} />)}</div>
        </section>
      )}
    </div>
  );
}
