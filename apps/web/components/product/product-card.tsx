import { formatMoney } from "@vybe/domain";
import clsx from "clsx";
import { Package } from "lucide-react";
import Link from "next/link";
import type { ProductDto } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";

export function priceLabel(p: Pick<ProductDto, "price" | "currency">) {
  if (!p.price) return "";
  return p.price.min === p.price.max ? formatMoney(p.price.min, p.currency) : `From ${formatMoney(p.price.min, p.currency)}`;
}

/** Shop grid card (consumer, dark surfaces). */
export function ProductCard({ product, showBusiness = true }: { product: ProductDto; showBusiness?: boolean }) {
  const unavailable = !product.availability.available;
  return (
    <Link href={`/p/${product.id}`} className="group block overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-white/10 transition hover:bg-white/[0.06]">
      <div className="relative aspect-square overflow-hidden bg-ink-800">
        {product.images[0] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.images[0].url} alt="" loading="lazy" className={clsx("size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]", unavailable && "opacity-60")} />
        ) : (
          <div className="grid size-full place-items-center"><Package className="size-8 text-ink-500" aria-hidden /></div>
        )}
        {product.price?.onSale && <span className="absolute top-2 start-2 rounded-md bg-volt-400 px-2 py-0.5 text-[11px] font-bold text-ink-950">−{product.price.maxDiscountPct}%</span>}
        {product.availability.reason === "out_of_stock" && <span className="absolute top-2 end-2 rounded-md bg-ink-950/80 px-2 py-0.5 text-[11px] font-semibold text-white"><Tr>{"Sold out"}</Tr></span>}
      </div>
      <div className="p-3.5">
        {showBusiness && <p className="truncate text-xs text-ink-400"><bdi>{product.business.name}</bdi></p>}
        <p className="line-clamp-2 text-sm font-semibold text-white"><bdi>{product.title}</bdi></p>
        <p className="mt-1 text-sm font-semibold text-ink-100">{priceLabel(product)}</p>
        {product.availability.reason === "not_shipping_to_country" && <p className="mt-1 text-xs text-ink-400"><Tr>{"Doesn't ship to your country"}</Tr></p>}
      </div>
    </Link>
  );
}
