"use client";

import React from 'react';
import Image from 'next/image';
import { useQuote } from '@/contexts/QuoteContext';
import type { Product } from '@/lib/db/types';
import { resolveCategoryImage } from '@/lib/catalog/category-images';

/**
 * The picture of a product: its own photo when those are switched on, else the
 * illustration of its category. Fills its parent, which must be positioned.
 */
export function ProductThumb({ product, sizes }: { product: Product; sizes: string }) {
  const { categories } = useQuote();
  const photo = process.env.NEXT_PUBLIC_ENABLE_PRODUCT_IMAGES === 'true'
    ? product.images?.find((img) => img.isPrimary) || product.images?.[0]
    : undefined;
  const fallback = resolveCategoryImage(categories.find((c) => c.id === product.categoryId), product.categoryId);
  const image = photo ? { url: photo.url, unoptimized: false } : fallback;
  if (!image) return null;
  // Decorative: the product name is always written next to it.
  return (
    <Image src={image.url} alt="" fill sizes={sizes} unoptimized={image.unoptimized} style={{ objectFit: 'contain' }} />
  );
}
