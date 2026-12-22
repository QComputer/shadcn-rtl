"use client"
import { appFetch } from "@/lib/app-base-path";

import { useState, useEffect, use } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { OrganizationRootLink } from "@/components/public/organization-root-link"
import {
  Search,
  MapPin,
  Phone,
  Mail,
  Clock,
  ChevronRight,
  Package,
  Filter,
  Grid,
  List,
  Calendar,
  Van,
  LocateFixedIcon,
  ShoppingCart,
  Check,
} from "lucide-react"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button, buttonVariants } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { getDictionary, getDictValue } from "@/lib/dictionary"
import { formatToman, toPersianDigits } from "@/lib/persian"
import { useCart } from "@/lib/contexts/cart-context"
import { Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog"
import { DialogTitle } from "@radix-ui/react-dialog"
import { ShopStatusBadge } from "@/components/ShopStatusBadge"
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { PublicImage } from "@/components/public/public-image"
import { themedCardImage } from "@/lib/retail/card-presentation"
import { useCatalogTheme } from "@/components/retail/use-catalog-theme"
import { buildShopProductPath, buildShopPublicPath, isShopCustomDomainPathname } from "@/lib/shop-public-paths"
import {
  countVisibleProductsByCategory,
  getShopMenuProductInventory,
  getVisibleShopMenuProducts,
} from "@/lib/shop-menu-filter"

interface ProductVariant {
  id: string
  name: string | null
  sku: string | null
  price: number | null
  inventory: number
  description: string | null
  isActive: boolean
  isDeleted: boolean
  cardAppearance?: { light: string | null; dark: string | null; lightSrcSet?: string; darkSrcSet?: string; configured?: boolean } | null
}

interface Product {
  id: string
  slug: string | null
  name: string
  description: string | null
  basePrice: number
  image: string | null
  aiPrimaryMediaAssetId?: string | null
  cardAppearance?: { light: string | null; dark: string | null; lightSrcSet?: string; darkSrcSet?: string; configured?: boolean } | null
  trackInventory: boolean
  discountType: "none" | "percentage" | "fixed" | string | null
  discountValue: number | string | null
  variants: ProductVariant[]
  sortOrder: number
  isActive: boolean
  deletedAt: boolean
}

interface ProductCategory {
  id: string
  slug: string | null
  name: string
  description: string | null
  image: string | null
  products: Product[]
  isActive: boolean
  deletedAt: boolean
}

interface BusinessHour {
  day: string
  openTime: string
  closeTime: string
  isOpen: boolean
}

interface Organization {
  id: string
  name: string
  slug: string
  description: string | null
  address: string | null
  phone: string | null
  email: string | null
  logo: string | null
  coverImage: string | null
  type: string
  isOpen: boolean
  lat: number | null
  lng: number | null
}

interface OrganizationSettings {
  currency: string
  enablePickup: boolean
  enableDelivery: boolean
  minimumOrderAmount: number | null
  deliveryRadius: number | null
}

interface ShopData {
  organization: Organization
  categories: ProductCategory[]
  //businessHours: BusinessHour[]
  settings: OrganizationSettings
}


export default function ShopPage({
  params, modernProductExperience = false
}: {
  params: Promise<{ locale: string; slug: string }>
  modernProductExperience?: boolean
}) {
  const router = useRouter()
  const resolvedParams = use(params)
  const locale = resolvedParams.locale
  const slug = resolvedParams.slug

  const [mounted, setMounted] = useState(false)
  const [data, setData] = useState<ShopData | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingSilently, setLoadingSilently] = useState(true)
  const [trigger, setTrigger] = useState(false)
  const [isOpen, setIsOpen] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [dict, setDict] = useState<ReturnType<typeof getDictionary> | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [addingToCart_VariantId, setAddingToCart_VariantId] = useState<string | null>(null)
  const [addingToCart, setAddingToCart] = useState<string | null>(null)
  const [addedToCart, setAddedToCart] = useState<string | null>(null)
  const [addedToCart_VariantId, setAddedToCart_VariantId] = useState<string | null>(null)
  // Get cart functions from context
   const { addToCart } = useCart()
  const catalogTheme = useCatalogTheme()
  const cardTheme = catalogTheme ?? "light"

  const resolveCardImage = (appearance: { light: string | null; dark: string | null; lightSrcSet?: string; darkSrcSet?: string; configured?: boolean } | null | undefined, fallbackImage: string | null) => {
    const variantAppearance = appearance
    const resolvedAppearance = variantAppearance ?? { light: null, dark: null, configured: false }
    const image = themedCardImage(resolvedAppearance, cardTheme, fallbackImage ?? null)
    return image
  }

  const handleAddToCart = async (product: Product | null) => {
    if (!product) return

    if (product.variants?.length > 1){
      if (modernProductExperience) { router.push(productHref(product)); return }
    //console.log('-------product:',product);

      setAddingToCart(product.id)
      setSelectedProduct(product)
      return
    }

    //console.log('-------product:',product);
    const variantId = product.variants[0]?.id
    if (!variantId) return

    setAddingToCart(product.id)
    handleAddVariantToCart(variantId)
    setAddingToCart(null)
  }

  const handleAddVariantToCart = async (variantId: string) => {
      setAddingToCart_VariantId(variantId)
      try {
      await addToCart(variantId, 1)
      setAddedToCart_VariantId(variantId)
      setTimeout(() => setAddedToCart_VariantId(null), 3000)
      setTimeout(() => setSelectedVariant(null), 600)
      setTimeout(() => setAddingToCart(null), 600)
      setSelectedProduct(null)
    } catch (err) {
      console.error("Error adding to cart:", err)
    } finally {
      setAddingToCart_VariantId(null)
    }
  }

  const t = (key: string): string => {
    if (!dict) return key
    return getDictValue(dict, key)
  }

  const getFilteredProducts = () => {
    if (!data?.categories) return []
    return getVisibleShopMenuProducts(data.categories, { selectedCategoryId, searchQuery })
  }

  const isCustomDomain = mounted && typeof window !== "undefined"
    ? isShopCustomDomainPathname({ pathname: window.location.pathname, locale, shopSlug: slug })
    : false

  const productHref = (product: Product) => buildShopProductPath({
    locale,
    shopSlug: slug,
    productSegment: product.slug || product.id,
    isCustomDomain,
  })

  function getTotalProducts() {
  let total = 0;
  if (data) {
    data.categories.map((c)=>{
    total += countVisibleProductsByCategory(c)
  })}
  return total
}
    const fetchDataSilently = async () => {
        setLoadingSilently(true)
      try {
      const response = await appFetch(`/api/public/organizations/${slug}/shop`)
      if (!response.ok) {
        throw new Error("Failed to fetch shop data")
      }
      const data = await response.json()
      if (!data.organization) {
        throw new Error("Failed to fetch shop data")
      }
      //console.log("------------------------shop data response", data);
        setData(data)

      setIsOpen(data?.organization?.isOpen || false)
    } catch (err) {
        console.error("Error fetching shop public:", err)
        setLoadingSilently(false)
      } finally {
        setLoadingSilently(false)
      }
      setTrigger(false)
      setTimeout(fetchDataSilently, 5000)
    }


  useEffect(() => {
    setMounted(true)

    // Load dictionary
    import("@/lib/dictionary").then(({ getDictionary }) => {
      setDict(getDictionary(locale))
    })

    // Fetch shop data
    appFetch(`/api/public/organizations/${slug}/shop`)
      .then(res => {
        if (!res.ok) throw new Error("Shop not found")
        return res.json()
      })
      .then(data => {
        //console.log(data);

        setData(data)
        setLoading(false)
      })
      .catch(err => {
        setError(err.message)
        setLoading(false)
      })
      trigger && fetchDataSilently()

  }, [locale, slug])

type PriceInfo = {
  display: number | string
  original: number | null
  isDiscounted: boolean
}

const getDisplayPrice = (product: Product): PriceInfo => {
  const toNumber = (value: number | string | null | undefined): number | null => {
    if (value == null) return null
    return typeof value === "number" ? value : Number(value)
  }

  const rawOriginal = toNumber(product.discountValue)
  const validVarPrices = product.variants
    .filter(v => v.isActive && !v.isDeleted && v.price != null)
    .map(v => toNumber(v.price))
    .filter((p): p is number => p != null)

  const hasDiscount = (product.discountType === "percentage" || product.discountType === "fixed") && rawOriginal != null && rawOriginal > 0

  const baseFrom = (): number | null => {
    if (validVarPrices.length > 0) return Math.min(...validVarPrices)
    return toNumber(product.basePrice)
  }

  const base = baseFrom()
  if (base == null) return { display: 0, original: null, isDiscounted: false }

  const original = hasDiscount ? (product.discountType === "percentage" ? +(base / (1 - rawOriginal / 100)).toFixed(2) : +(base + rawOriginal).toFixed(2)) : null
  const display = original != null ? base : (validVarPrices.length > 0 ? validVarPrices[0] : base)

  return {
    display,
    original,
    isDiscounted: original != null && original > display,
  }
}

  // Get total inventory (Infinity = unlimited if trackInventory is false)
  const getTotalInventory = (product: Product): number => {
    return getShopMenuProductInventory(product)
  }

  if (!mounted || loading || !data) {
    return (
      <div className="min-h-screen bg-background">
        <Skeleton className="h-96 w-full" />
        <div className="container mx-auto px-4 py-8 space-y-8">
          <Skeleton className="h-12 w-2/3" />
          <Skeleton className="h-32 w-full" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-destructive">{t("errors.notFound")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">{error || "Shop not found"}</p>
            <Button className="mt-4">
              <OrganizationRootLink>{t("common.back")}</OrganizationRootLink>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (data) {
  //const { organization, categories, settings } = data
  const filteredProducts = getFilteredProducts()
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto">

      {/* Hero Section */}
      <section className="relative h-80 ">
        <div className="absolute inset-0 " />
        <PublicImage
          src={data?.organization?.coverImage}
          alt={`${data.organization.name} cover image`}
          kind="shop"
          className="w-full h-full object-cover opacity-40"
          decorative
        />
        <div className="container mx-auto px-2 relative z-10">
            <div
            className={"w-25 h-25 rounded-full border-2  overflow-hidden -mt-58 mx-5 bg-card mb-5"}>
              <PublicImage
                src={data.organization?.logo}
                alt={`${data.organization?.name ?? "Shop"} logo`}
                kind="shop"
                className="w-full h-full object-cover"
              />
            </div>
          <h1 className="text-2xl md:text-3xl font-bold mb-3 flex gap-4">
            {data.organization?.name}
            <div className="px-3">
            <ShopStatusBadge isOpen={data.organization?.isOpen}/>
            </div>

          </h1>
          {data.organization?.description && (
            <p className="text-sm mb-3 px-1">
              {data.organization.description}
            </p>
          )}
          <div className="flex flex-wrap gap-3 px-3">
            {data.settings?.enableDelivery && (
              <Badge variant="secondary">
                <Van className="h-3 w-3" />
                ارسال
              </Badge>
            )}
            {data.settings?.enablePickup && (
              <Badge variant="secondary">
                <MapPin className="h-4 w-4" />
                تحویل حضوری
              </Badge>
            )}
          </div>
        </div>
      </section>

      {/* Quick Info Bar */}
      <section className="border-b bg-card sticky top-0 z-5">
        <div className="container mx-auto px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap gap-3 text-sm">
              {data.organization?.phone && (
                <a
                  href={`tel:${data.organization.phone}`}
                  className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <Phone className="h-4 w-4" />
                  <span>{toPersianDigits(data.organization.phone)}</span>
                </a>
              )}
              {data.organization?.address && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <MapPin className="h-4 w-4" />
                  <span>{data.organization.address}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <section className="py-8">
        <div className="container mx-auto px-4">
          {/* Filters */}
          <div className="flex flex-col sm:flex-row gap-4 mb-6">
            <div className="relative flex-1">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t("common.search") || "جستجو..."}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pr-10"
              />
            </div>
            {modernProductExperience && <Link href={buildShopPublicPath({ locale, shopSlug: slug, subPath: "/discover", isCustomDomain })} className="inline-flex h-10 shrink-0 items-center justify-center rounded-md border border-input bg-background px-3 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">جست‌وجوی پیشرفته</Link>}
            <div className="flex gap-1">
              <Button
                variant={viewMode === "grid" ? "default" : "outline"}
                size="icon"
                onClick={() => setViewMode("grid")}
              >
                <Grid className="h-4 w-4" />
              </Button>
              <Button
                variant={viewMode === "list" ? "default" : "outline"}
                size="icon"
                onClick={() => setViewMode("list")}
              >
                <List className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Categories */}
          {data.categories.length > 1 && (
            <div className="mb-6 overflow-x-auto pb-2" role="group" aria-label={t("shop.categoryFilter") || "Category filter"}>
              <div className="flex w-max min-w-full gap-2">
              <button
                type="button"
                aria-pressed={selectedCategoryId === null}
                onClick={() => setSelectedCategoryId(null)}
                className={cn(buttonVariants({ variant: selectedCategoryId === null ? "default" : "outline", size: "sm" }), "shrink-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2")}
              >
                {t("shop.allProducts") || "All products"}
                <Badge
                  variant={selectedCategoryId === null ? "default" : "secondary"}
                  className="mr-2"
                >
                  {toPersianDigits(getTotalProducts())}
                </Badge>
              </button>
              {data.categories.map((category) => (
                <button
                  type="button"
                  key={locale+category.id}
                  aria-pressed={selectedCategoryId === category.id}
                  onClick={() => setSelectedCategoryId(category.id)}
                  className={cn(buttonVariants({ variant: selectedCategoryId === category.id ? "default" : "outline", size: "sm" }), "shrink-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2")}
                >
                  {category.name}
                  <Badge variant={selectedCategoryId === category.id ? "default" : "secondary"} className="mr-2">
                    {toPersianDigits(countVisibleProductsByCategory(category).toString())}
                  </Badge>
                </button>
              ))}
              </div>
            </div>
          )}

          {/* Products */}
          {filteredProducts.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <Package className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold mb-2">
                  {searchQuery || selectedCategoryId
                    ? t("shop.noMatchingProducts") || "No matching products"
                    : t("shop.noProducts") || "No products available"
                  }
                </h3>
                <p className="text-muted-foreground">
                  {searchQuery || selectedCategoryId
                    ? t("shop.adjustFilters") || "Adjust filters to see more products"
                    : t("shop.productsComingSoon") || "Products will be added soon"
                  }
                </p>
              </CardContent>
            </Card>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {filteredProducts.map((product) => {
                const inventory = getTotalInventory(product)
                const priceInfo = getDisplayPrice(product)
                const isDiscounted = priceInfo.isDiscounted
                const displayPrice = typeof priceInfo.display === "number" ? priceInfo.display : 0
                const originalPrice = priceInfo.original

                return (
                    <Card key={locale+product.id} className="hover:shadow-md transition-shadow overflow-hidden h-full">
                      <CardTitle>
                      <div className="aspect-square bg-muted relative -mt-4 -mb-4">
                      <Link   href={productHref(product)}>
                      <PublicImage
                        src={resolveCardImage(product.variants.length === 1 ? product.variants[0]?.cardAppearance : product.cardAppearance, product.image).src}
                        srcSet={resolveCardImage(product.variants.length === 1 ? product.variants[0]?.cardAppearance : product.cardAppearance, product.image).srcSet}
                        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                        alt={product.name}
                        kind="product"
                        className="w-full h-full object-cover"
                      />
                        </Link>
                        {product.trackInventory && inventory === 0 && (
                          <div className="absolute inset-0 bg-background/80 flex items-center justify-center">
                            <Badge variant="secondary">ناموجود</Badge>
                          </div>
                        )}
                        {isDiscounted && product.trackInventory && inventory > 0 && (
                          <div className="absolute top-2 right-2">
                            <Badge variant="destructive" className="text-xs">
                              {toPersianDigits(Math.round(((originalPrice || displayPrice) - displayPrice) / (originalPrice || displayPrice) * 100))}% تخفیف
                            </Badge>
                          </div>
                        )}
                      </div>
                    </CardTitle>
                      <CardContent className="p-3">
                        <p className="text-xs text-muted-foreground mb-1">
                          {product.categoryName}
                        </p>
                        <h3 className="font-medium line-clamp-2 mb-2 text-sm">
                          {product.name}
                        </h3>
                        <div className="flex items-center justify-between">
                          <div className="flex flex-col">
                            {isDiscounted && originalPrice ? (
                              <>
                                <span className="font-bold text-primary">
                                  {formatToman(displayPrice)}
                                </span>
                                <span className="text-xs text-muted-foreground line-through">
                                  {formatToman(originalPrice)}
                                </span>
                              </>
                            ) : (
                              <span className="font-bold text-primary">
                                {formatToman(displayPrice)}
                              </span>
                            )}
                          </div>
                          {product.trackInventory && product.variants.length > 1 && (
                            <Badge variant="outline" className="text-xs">
                              {toPersianDigits(product.variants.length.toString())} نوع
                            </Badge>
                          )}
                        </div>
                      </CardContent>
                      <CardFooter>
                  <Button
                  size="default"
                  className={"flex-1 gap-2"}
                  disabled={addingToCart == product.id || (modernProductExperience && !product.variants.length)}
                  onClick={() => handleAddToCart(product)}
                >
                  {addedToCart_VariantId == product.variants[0]?.id ? (
                    <>
                      <Check className="h-5 w-5" />
                      اضافه شد
                    </>
                  ) : (
                    <>
                      <ShoppingCart className="h-5 w-5 " />
                      {addingToCart == product.id ? "در حال افزودن..." : "افزودن به سبد"}
                    </>
                  )}
                </Button>
                      </CardFooter>
                    </Card>
                )
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {filteredProducts.map((product) => {
                const inventory = getTotalInventory(product)
                const priceInfo = getDisplayPrice(product)
                const displayPrice = typeof priceInfo.display === "number" ? priceInfo.display : 0
                const isDiscounted = priceInfo.isDiscounted
                const originalPrice = priceInfo.original

                return (
                    <Card key={locale+product.id} className="hover:shadow-md transition-shadow">
                      <CardContent className="px-4 py-1">

                        <div className="flex gap-4">
                               <div className="w-24 h-24 bg-muted rounded-lg overflow-hidden flex-shrink-0">
                          <Link href={productHref(product)}>
                              <PublicImage
                                src={resolveCardImage(product.variants.length === 1 ? product.variants[0]?.cardAppearance : product.cardAppearance, product.image).src}
                        srcSet={resolveCardImage(product.variants.length === 1 ? product.variants[0]?.cardAppearance : product.cardAppearance, product.image).srcSet}
                        sizes="96px"
                                alt={product.name}
                                kind="product"
                                className="w-full h-full object-cover"
                              />
                            </Link>
                          </div>

                          <div className="flex-1 min-w-0">

                            <p className="text-xs text-muted-foreground mb-1">
                              {product.categoryName}
                            </p>

                            <h3 className="font-medium mb-1">{product.name}</h3>
                            {product.description && (
                              <p className="text-sm text-muted-foreground line-clamp-2 mb-2">
                                {product.description}
                              </p>
                            )}
                            <div className="flex items-center justify-between pt-2">
                              <div className="flex flex-col">
                                {isDiscounted && originalPrice ? (
                                  <>
                                    <span className="font-bold text-primary">
                                      {formatToman(displayPrice)}
                                    </span>
                                    <span className="text-xs text-muted-foreground line-through">
                                      {formatToman(originalPrice)}
                                    </span>
                                  </>
                                ) : (
                                  <span className="font-bold text-primary">
                                    {formatToman(displayPrice)}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                {product.trackInventory && product.variants.length > 1 && (
                                  <Badge variant="outline" className="text-xs">
                                    {toPersianDigits(product.variants.length.toString())} نوع
                                  </Badge>
                                )}

                                <Button
                                className={"flex-1 gap-2 w-28"}
                                disabled={addingToCart == product.id || (modernProductExperience && !product.variants.length)}
                                onClick={() => handleAddToCart(product)}
                              >
                                {(product.variants?.length>0 && addedToCart_VariantId == product.variants[0]?.id) ? (
                                  <>
                                    اضافه شد
                                    <Check className="h-5 w-5" />
                                  </>
                                ) : (
                                  <>
                                    <p className="text-xs">{addingToCart == product.id ? "در حال افزودن  ..." : "افزودن به سبد"}</p>
                                    {addingToCart !== product.id && <ShoppingCart className="h-5 w-5 -mx-1" />}
                                  </>
                                )}
                                </Button>
                              </div>

                            </div>

                          </div>

                        </div>

                      </CardContent>
                    </Card>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </div>
      <Dialog open={selectedProduct!=null} onOpenChange={() => {
        setSelectedProduct(null)
        setAddingToCart(null)
      }}
        >
              <DialogContent>
              <DialogHeader>

                <DialogTitle>{selectedProduct?.name || "انتخاب کنید"}</DialogTitle>
              </DialogHeader><div className="w-full max-h-35  bg-muted rounded-lg overflow-hidden flex-shrink-0">



                <PublicImage
                  src={selectedProduct ? resolveCardImage(selectedProduct.variants.length === 1 ? selectedProduct.variants[0]?.cardAppearance : selectedProduct.cardAppearance, selectedProduct.image).src : null}
                  alt={selectedProduct?.name || "Product image"}
                  kind="product"
                  className="w-full h-full object-cover"
                />
                </div>
                    <ScrollArea className={cn(" py-2 max-h-100")} dir="rtl">
              <div className="grid grid-cols-1 gap-5">
               {selectedProduct &&
               selectedProduct.variants.map((v)=><div key={v.id}>{
                  <Card key={v.id} className="hover:shadow-md transition-shadow">
                      <CardContent className="grid grid-cols-2 gap-10">
                        <div className="flex gap-4">

                          <div className="flex-1 min-w-0">


                            <h3 className="font-medium">{v.name}</h3>
                            {v.description && (
                              <p className="text-xs text-muted-foreground line-clamp-2 mb-1">
                                {v.description}
                              </p>
                            )}
                            <div className="flex items-center justify-between pt-1">

                              <span className="font-bold text-primary">
                                {formatToman(v.price)}
                              </span>
                              <div className="flex items-center gap-2">

                              </div>

                            </div>

                          </div>

                        </div>

                                      <Button
                                className={"flex-1 gap-2 w-28"}
                                disabled={addingToCart_VariantId == v.id}
                            onClick={()=>handleAddVariantToCart(v.id)}
                              >
                                {addedToCart_VariantId == v.id ? (
                                  <>
                                    اضافه شد
                                    <Check className="h-5 w-5" />
                                  </>
                                ) : (
                                  <>
                                    <p className="text-xs">{addingToCart_VariantId == v.id ? "در حال افزودن  ..." : "افزودن به سبد"}</p>
                                    {addingToCart_VariantId !== v.id && <ShoppingCart className="h-5 w-5 -mx-1" />}
                                  </>
                                )}
              </Button>
                                </CardContent>
                    </Card>

              }</div>)
                }
              </div>
      </ScrollArea>

              </DialogContent>
      </Dialog>
    </div>
  )}
}
