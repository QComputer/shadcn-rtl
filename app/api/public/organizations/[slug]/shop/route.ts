import { legacyPaymentMessage } from "@/lib/legacy-order-payment";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canReadAiMediaEntityAttachmentColumns } from "@/lib/services/ai-media-entity-attachment-service";
import { hasOrganizationCapability } from "@/lib/organization-capabilities";
import { sortShopMenuCategories } from "@/lib/shop-menu-filter";
import { getCardImage } from "@/lib/retail/image-derivatives";
import { isImageDerivatives } from "@/lib/retail/image-derivatives.server";
import { readGallerySettings } from "@/lib/retail/product-galleries";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const includeAiMediaAttachment = canReadAiMediaEntityAttachmentColumns();
    const organization = await prisma.organization.findFirst({
      where: { slug, isActive: true, deletedAt: null, isPlatformOwner: false },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        address: true,
        phone: true,
        email: true,
        logo: true,
        coverImage: true,
        type: true,
        isOpen: true,
        isActive: true,
        capabilitiesInitializedAt: true,
        capabilities: { select: { key: true, status: true } },
      },
    });

    if (!organization || !hasOrganizationCapability({
      legacyType: organization.type,
      capabilitiesInitializedAt: organization.capabilitiesInitializedAt,
      capabilities: organization.capabilities,
    }, "SHOP")) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    const organizationCategories = await prisma.productCategory.findMany({
      where: {
        organizationSlug: slug,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        sortOrder: true,
        image: true,
        products: {
          select: {
            id: true,
            slug: true,
            name: true,
            basePrice: true,
            description: true,
            trackInventory: true,
            sortOrder: true,
            image: true,
            gallerySettings: true,
            ...(includeAiMediaAttachment ? { aiPrimaryMediaAssetId: true } : {}),
            isActive: true,
            deletedAt: true,
            discountType: true,
            discountValue: true,
            variants: {
              where: {
                deletedAt: null,
              },
              select: {
                id: true,
                name: true,
                sku: true,
                price: true,
                inventory: true,
                allowBackOrder: true,
                deletedAt: true,
              },
            },
          },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
        },
        isActive: true,
        deletedAt: true,
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
    });
    
    // Collect themed card appearance image IDs across products and variants for batch resolution.
    const appearanceImageIds = new Set<string>();
    for (const category of organizationCategories) {
      for (const product of category.products) {
        const settings = readGallerySettings(product.gallerySettings);
        if (settings?.appearance?.lightImageId) appearanceImageIds.add(settings.appearance.lightImageId);
        if (settings?.appearance?.darkImageId) appearanceImageIds.add(settings.appearance.darkImageId);
        for (const variant of product.variants ?? []) {
          const pair = settings?.variantAppearances?.find((p) => p.variantId === variant.id);
          if (pair?.lightImageId) appearanceImageIds.add(pair.lightImageId);
          if (pair?.darkImageId) appearanceImageIds.add(pair.darkImageId);
        }
      }
    }

    const productImageUrls = [...new Set(organizationCategories.flatMap(category => category.products.flatMap(product => product.image ? [product.image] : [])))];
    const appearanceImages = await prisma.image.findMany({
      where: {
        OR: [{ id: { in: [...appearanceImageIds] } }, { url: { in: productImageUrls } }],
        organizationId: organization.id,
        access: "PUBLIC",
      },
      select: { id: true, url: true, derivatives: true },
    });
    const appearanceById = new Map(appearanceImages.map((img) => [img.id, img]));
    const imageByUrl = new Map(appearanceImages.map(img => [img.url, img]));
    function cardSource(image: (typeof appearanceImages)[number] | undefined, fallback: string | null) {
      const owned = image ?? (fallback ? imageByUrl.get(fallback) : undefined);
      if (!owned || !isImageDerivatives(owned.derivatives)) return { src: fallback, srcSet: undefined };
      return getCardImage(owned.derivatives, owned.url);
    }

    // Get product categories with products
    const activeCategories = organizationCategories
      .map((category) => ({
        ...category,
        products: category.products
          .filter((p) => p.isActive && !p.deletedAt)
          .map((product) => {
            const settings = readGallerySettings(product.gallerySettings);
            const baseLight = settings?.appearance?.lightImageId
              ? appearanceById.get(settings.appearance.lightImageId)
              : undefined;
            const baseDark = settings?.appearance?.darkImageId
              ? appearanceById.get(settings.appearance.darkImageId)
              : undefined;
            const productHasAppearance = Boolean(baseLight || baseDark);
            const lightSrc = baseLight?.url ?? baseDark?.url ?? product.image ?? null;
            const darkSrc = baseDark?.url ?? baseLight?.url ?? product.image ?? null;
            const lightCard = cardSource(baseLight ?? baseDark, lightSrc);
            const darkCard = cardSource(baseDark ?? baseLight, darkSrc);
            const productCardAppearance = {
              light: lightSrc,
              dark: darkSrc,
              lightSrcSet: lightCard.srcSet,
              darkSrcSet: darkCard.srcSet,
              configured: productHasAppearance,
            };
            const variantCardAppearances = new Map<string, { light: string | null; dark: string | null; lightSrcSet?: string; darkSrcSet?: string; configured: boolean }>();
            for (const variant of product.variants ?? []) {
              const pair = settings?.variantAppearances?.find((p) => p.variantId === variant.id);
              const vLight = pair?.lightImageId ? appearanceById.get(pair.lightImageId) : undefined;
              const vDark = pair?.darkImageId ? appearanceById.get(pair.darkImageId) : undefined;
              const variantHasAppearance = Boolean(vLight || vDark);
              variantCardAppearances.set(variant.id, {
                light: vLight?.url ?? vDark?.url ?? productCardAppearance.light,
                dark: vDark?.url ?? vLight?.url ?? productCardAppearance.dark,
                lightSrcSet: vLight || vDark ? cardSource(vLight ?? vDark, null).srcSet : productCardAppearance.lightSrcSet,
                darkSrcSet: vDark || vLight ? cardSource(vDark ?? vLight, null).srcSet : productCardAppearance.darkSrcSet,
                configured: variantHasAppearance,
              });
            }
            return {
              ...product,
              cardAppearance: productCardAppearance,
              variants: product.variants.map((variant) => ({
                ...variant,
                cardAppearance: variantCardAppearances.get(variant.id),
              })),
            };
          }),
      }))
      .filter(
        (category) =>
          category.isActive &&
          !category.deletedAt &&
          category.products.length > 0,
      );

    const categories = sortShopMenuCategories(activeCategories)
    // Get organization settings without mutating public GET state and without loading
    // the Organization relation. Some deployed databases do not yet have newer
    // Organization columns such as lat/lng, so this route must select only the
    // public shop fields it needs.
    const settings = await prisma.organizationSettings.findUnique({
      where: {
         organizationSlug: slug,
      },
      select: {
        currency: true,
        enablePickup: true,
        enableDelivery: true,
        minimumOrderAmount: true,
        deliveryRadius: true,
        deliveryFee: true,
      },
    });

    const paymentSettings = await prisma.paymentSettings.findUnique({
      where: {
        organizationSlug: slug,
      },
      select: {
        id: true,
        organizationSlug: true,
        cardOwnerName: true,
        settings: true,
        paymentCondition: true,
        paymentMethodInt: true,
        cardNumber: true,
      },
    });

    const resolvedSettings = settings ?? {
      currency: "IRR",
      enablePickup: true,
      enableDelivery: true,
      minimumOrderAmount: null,
      deliveryRadius: null,
      deliveryFee: null,
    };

    const {
      capabilities: _capabilities,
      capabilitiesInitializedAt: _capabilitiesInitializedAt,
      ...publicOrganization
    } = organization;

      const { settings: paymentConfiguration, ...publicPaymentSettings } = paymentSettings ?? {};
    return NextResponse.json({
        organization: publicOrganization,
        categories: categories,
        settings: resolvedSettings,
        paymentSettings: paymentSettings ? {
          ...publicPaymentSettings, legacyCheckoutMessage: legacyPaymentMessage(paymentConfiguration),
        } : null,
      });
  } catch (error) {
    console.error("Error getting shop organization:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
