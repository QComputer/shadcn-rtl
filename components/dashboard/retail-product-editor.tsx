"use client";

import Link from "next/link";
import { useAuth } from "@/hooks/use-auth";
import { catalogProfile } from "@/lib/retail/product-workspace";
import { buildSingleDimensionDrafts } from "@/lib/retail/single-dimension-variants";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Eye, Plus, Save, Store, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { buildNewRetailVariantDrafts, generateRetailSizeRange } from "@/lib/retail/draft-variant-generation";
import { retailEditorSnapshot } from "@/lib/retail/editor-snapshot";
import { hasPurchasableVariant, originalVariantPosition, restoreVariantDeletions, type PendingVariantDeletion } from "@/lib/retail/variant-deletion-draft";
import RetailVariantMatrix from "./retail-variant-matrix";
import { compareRetailSizes } from "@/lib/retail/product-detail";
import { formatRetailSize } from "@/lib/retail/format-size";
import { findRetailOptionDefinition, parseRetailOptionList, retailNumericInput } from "@/lib/retail/merchant-size-input";

import { allowsRetailFreeformColor } from "@/lib/retail/product-galleries";
import { AssignedGallery, RetailMediaPicker } from "./retail-media-picker";
import { colorGroupKey, inferColorGallery, type GallerySettings, type GallerySettingsInput } from "@/lib/retail/product-galleries";
import { ProductAppearanceEditor, type ProductAppearanceSettings } from "./product-appearance-editor";

type Locale = "fa" | "en" | "ar";
type Definition = { id: string; key: string; label: string; scope: "PRODUCT" | "VARIANT_OPTION"; valueType: "TEXT" | "NUMBER" | "BOOLEAN" | "ENUM"; displayUnit: string | null; allowedValues: unknown };
type Category = { id: string; name: string; isActive: boolean };
type ImageItem = { id: string; url: string; filename?: string | null };
type Attribute = { definitionId: string; value: string | number | boolean };
type ProductGallerySettings = GallerySettings & ProductAppearanceSettings;
type ProductRecord = { id: string; variantRevision: string; name: string; brand: string | null; slug: string | null; description: string | null; isActive: boolean; trackInventory: boolean; basePrice: number; gallerySettings: ProductGallerySettings | null; galleryMedia?: ImageItem[]; appearanceMedia?: ImageItem[]; legacyImageUrl?: string | null; category: { id: string; name: string; isActive: boolean }; categoryIds: string[]; tags: Array<{ id: string; name: string }>; imageIds: string[]; images: ImageItem[]; attributes: Attribute[]; variants: VariantRecord[] };
type VariantRecord = { galleryMode?: "INHERIT" | "OVERRIDE" | null; id: string; name: string | null; sku: string | null; price: number | null; inventory: number; reservedQuantity: number; allowBackOrder: boolean; manuallyUnavailable: boolean; options: Attribute[]; imageIds: string[]; images: ImageItem[] };
type VariantDraft = { galleryMode: "INHERIT" | "OVERRIDE"; id?: string; name: string; sku: string; price: string; inventory: string; reservedQuantity: number; allowBackOrder: boolean; manuallyUnavailable: boolean; options: Record<string, string>; imageIds: string[] };

const strings = {
  fa: {
    titleNew: "افزودن محصول فروشگاه", titleEdit: "مدیریت محصول فروشگاه", intro: "مشخصات محصول، دسته‌ها، تگ‌ها و گونه‌های قابل خرید را وارد کنید.", back: "بازگشت به کاتالوگ", name: "نام محصول", brand: "برند", slug: "نشانی کوتاه (اختیاری)", description: "توضیحات محصول", category: "دسته‌بندی اصلی", categories: "دسته‌بندی‌های دیگر", tags: "تگ‌ها", tagsHelp: "هر تگ را با ویرگول جدا کنید", choose: "انتخاب کنید", productAttributes: "ویژگی‌های محصول", variantOptions: "گزینه‌های گونه خرید", noDefinitions: "برای تعریف ویژگی‌ها به کاتالوگ فروشگاه بروید.", addVariant: "افزودن گونه خرید", variant: "گونه خرید", variantName: "عنوان گونه", sku: "شناسه کالا (SKU)", price: "قیمت (تومان)", priceOverride: "قیمت اختصاصی (تومان)", priceInherit: "از قیمت پایه ارث‌بری می‌شود", priceOverridePlaceholder: "خالی بگذارید تا از قیمت پایه استفاده شود", inventory: "موجودی", reserved: "رزرو شده", backorder: "پذیرش سفارش در نبود موجودی", unavailable: "خرید غیرفعال", unavailableHelp: "وقتی فعال است، این گونه حتی در صورت موجود بودن قابل خرید نیست.", images: "تصاویر محصول", variantImages: "تصاویر این گونه", upload: "افزودن تصویر", remove: "حذف تصویر", save: "ذخیره پیش‌نویس", saveChanges: "ذخیره تغییرات", preview: "پیش‌نمایش", publish: "انتشار در فروشگاه", unpublish: "برداشتن از فروشگاه", storeLink: "نمایش در فروشگاه", draft: "پیش‌نویس خصوصی", previewBanner: "پیش‌نمایش مدیر فروشگاه · این کالا هنوز برای مشتریان منتشر نشده است", closePreview: "بستن پیش‌نمایش", noImage: "تصویری انتخاب نشده است",     variantsRequired: "برای انتشار، هر گونه به شناسه کالا و قیمت معتبر نیاز دارد و محصول باید تصویر عمومی داشته باشد.", variantSkuRequired: "هر نوع باید شناسه کالا (SKU) داشته باشد.", variantPriceRequired: "هر نوع باید قیمت معتبر داشته باشد.", productImageRequired: "محصول باید تصویر عمومی داشته باشد.", uploadError: "بارگذاری تصویر انجام نشد. نوع یا اندازه فایل را بررسی کنید.", genericError: "ذخیره انجام نشد. اطلاعات را بررسی و دوباره تلاش کنید.", saved: "تغییرات ذخیره شد.", publishNotice: "محصول منتشر شد.", unpublishNotice: "محصول از فروشگاه برداشته شد.", loading: "در حال بارگذاری اطلاعات…", inactiveCategory: "این دسته‌بندی غیرفعال است؛ برای انتشار آن را فعال کنید.", trueLabel: "بله", falseLabel: "خیر", add: "افزودن", deleting: "در حال بارگذاری…", stockConflict: "موجودی نمی‌تواند کمتر از مقدار رزروشده باشد.", public: "عمومی", matrix: "ساخت گونه‌ها از دو گزینه", matrixHelp: "دو ویژگی گونه را انتخاب کنید تا ترکیب‌های ممکن ساخته شوند.", firstOption: "ویژگی اول", secondOption: "ویژگی دوم", generate: "ایجاد ترکیب‌ها", removeVariant: "حذف این گونه", sameOption: "اعمال بر حسب ویژگی", optionValue: "مقدار ویژگی", applyGallery: "اعمال گالری محصول به گزینه‌ها", basePriceLabel: "قیمت پایه محصول (تومان)", basePriceHelp: "قیمت پیش‌فرض همه گونه‌ها. گونه‌های بدون قیمت اختصاصی از این مقدار استفاده می‌کنند.", sizeRange: "ساخت گونه‌ها از رنگ و سایز", sizeRangeHelp: "رنگ و سایز را انتخاب کنید، سپس بازه عددی سایز و گام را تنظیم کنید.", sizeDefinition: "ویژگی سایز", colorDefinition: "ویژگی رنگ", sizeStart: "شروع سایز", sizeEnd: "پایان سایز", sizeStep: "گام سایز", previewGeneration: "پیش‌نمایش ترکیب‌ها", generateVariants: "ایجاد ترکیب‌ها", variantsToCreate: "ترکیب جدید", existingVariants: "ترکیب موجود", previewErrors: "خطاها در پیش‌نمایش", applyAll: "اعمال به همه", clearPrice: "استفاده از قیمت پایه", groupBy: "گروه‌بندی بر اساس", expandAll: "گشایش همه", collapseAll: "جمع‌ شدن همه", bulkSetAvailable: "فعال کردن برای خرید", bulkSetUnavailable: "غیرفعال کردن برای خرید", bulkActions: "عملیات دسته‌ای", variantCount: "گونه", effectivePrice: "قیمت نهایی", halfSize: "نصفه", fullSize: "کامل", sizeUnit: "عدد", halfStep: "0.5", singleStep: "1", doubleStep: "2", tripleStep: "3", generating: "در حال ساخت...", variantLimit: "حداکثر ۱۰۰ گونه مجاز است.", noVariants: "هیچ گونه‌ای تعریف نشده است.", collapse: "جمع‌شدن",     expand: "گشایش", selectAll: "انتخاب همه", clearSelection: "لغو انتخاب", noColorDef: "برای ساخت خودکار، ویژگی رنگ و سایز باید تعریف شده باشد.", variants: "گونه خرید",
    halfStepLabel: "0.5 (نصفه)", singleStepLabel: "1 (یکه)", doubleStepLabel: "2 (دوه)", tripleStepLabel: "3 (سه‌ه)",
  },
  en: {
    titleNew: "Add retail product", titleEdit: "Manage retail product", intro: "Enter product details, categories, tags, and purchasable variants.", back: "Back to catalog", name: "Product name", brand: "Brand", slug: "URL slug (optional)", description: "Product description", category: "Primary category", categories: "Additional categories", tags: "Tags", tagsHelp: "Separate tags with commas", choose: "Choose…", productAttributes: "Product attributes", variantOptions: "Variant options", noDefinitions: "Add attribute definitions in Retail catalog first.", addVariant: "Add variant", variant: "Variant", variantName: "Variant name", sku: "SKU", price: "Price (Toman)", priceOverride: "Variant price (Toman)", priceInherit: "Inherits from base price", priceOverridePlaceholder: "Leave blank to inherit from product base price", inventory: "Inventory", reserved: "Reserved", backorder: "Allow back-ordering", unavailable: "Not for sale", unavailableHelp: "When enabled, this variant cannot be purchased even if stocked.", images: "Product gallery", variantImages: "Images for this variant", upload: "Add image", remove: "Remove image", save: "Save draft", saveChanges: "Save changes", preview: "Preview", publish: "Publish to storefront", unpublish: "Unpublish", storeLink: "View storefront", draft: "Private draft", previewBanner: "Merchant preview · This product is not visible to customers yet", closePreview: "Close preview", noImage: "No image selected",     variantsRequired: "Each variant needs a SKU and valid price to publish. Add at least one public product image.", variantSkuRequired: "Each variant needs a SKU.", variantPriceRequired: "Each variant needs a valid price.", productImageRequired: "Product needs at least one public image.", uploadError: "Image upload failed. Check the file type and size.", genericError: "Could not save. Check the fields and try again.", saved: "Changes saved.", publishNotice: "Product published.", unpublishNotice: "Product removed from the storefront.", loading: "Loading product data…", inactiveCategory: "This category is inactive. Activate it before publishing.", trueLabel: "Yes", falseLabel: "No", add: "Add", deleting: "Uploading…", stockConflict: "Inventory cannot be lower than the quantity already reserved.", public: "Public", matrix: "Build variants from two options", matrixHelp: "Choose two variant attributes to create their possible combinations.", firstOption: "First option", secondOption: "Second option", generate: "Generate combinations", removeVariant: "Remove variant", sameOption: "Apply by attribute", optionValue: "Option value", applyGallery: "Apply gallery to options", basePriceLabel: "Product base price (Toman)", basePriceHelp: "Default price for all variants. Variants with no override price use this value.", sizeRange: "Generate variants from color & size", sizeRangeHelp: "Select color and size attributes, then set the numeric size range and step.", sizeDefinition: "Size attribute", colorDefinition: "Color attribute", sizeStart: "Size start", sizeEnd: "Size end", sizeStep: "Size step", previewGeneration: "Preview combinations", generateVariants: "Generate variants", variantsToCreate: "New combinations", existingVariants: "Existing combinations", previewErrors: "Preview errors", applyAll: "Apply to all", clearPrice: "Use base price", groupBy: "Group by", expandAll: "Expand all", collapseAll: "Collapse all", bulkSetAvailable: "Make available", bulkSetUnavailable: "Mark unavailable", bulkActions: "Bulk actions", variantCount: "variants", effectivePrice: "Effective price", halfSize: "half", fullSize: "full", sizeUnit: "size", halfStep: "0.5", singleStep: "1", doubleStep: "2", tripleStep: "3", generating: "Generating...", variantLimit: "Maximum 100 variants allowed.", noVariants: "No variants defined.", collapse: "Collapse",     expand: "Expand", selectAll: "Select all", clearSelection: "Clear selection", noColorDef: "To auto-generate, both color and size attributes must be defined.", variants: "variants",
    halfStepLabel: "0.5 (half)", singleStepLabel: "1 (single)", doubleStepLabel: "2 (double)", tripleStepLabel: "3 (triple)",
  },
  ar: {
    titleNew: "إضافة منتج للبيع بالتجزئة", titleEdit: "إدارة المنتج", intro: "أدخل تفاصيل المنتج والفئات والوسوم وخيارات الشراء.", back: "العودة إلى الكتالوج", name: "اسم المنتج", brand: "العلامة التجارية", slug: "الرابط المختصر (اختياري)", description: "وصف المنتج", category: "الفئة الرئيسية", categories: "فئات إضافية", tags: "الوسوم", tagsHelp: "افصل الوسوم بفواصل", choose: "اختر…", productAttributes: "سمات المنتج", variantOptions: "خيارات المنتج", noDefinitions: "أضف تعريفات السمات في كتالوج المتجر أولاً.", addVariant: "إضافة خيار", variant: "الخيار", variantName: "اسم الخيار", sku: "رمز المنتج", price: "السعر (تومان)", priceOverride: "سعر الخيار (تومان)", priceInherit: "يورث من السعر الأساسي", priceOverridePlaceholder: "اتركه فارغًا للوراثة من السعر الأساسي للمنتج", inventory: "المخزون", reserved: "محجوز", backorder: "السماح بالطلب عند نفاد المخزون", unavailable: "غير قابل للبيع", unavailableHelp: "عند التفعيل، لا يمكن شراء هذا الخيار حتى لو كان متوفرًا.", images: "صور المنتج", variantImages: "صور هذا الخيار", upload: "إضافة صورة", remove: "إزالة الصورة", save: "حفظ كمسودة", saveChanges: "حفظ التغييرات", preview: "معاينة", publish: "النشر في المتجر", unpublish: "إلغاء النشر", storeLink: "عرض المتجر", draft: "مسودة خاصة", previewBanner: "معاينة التاجر · المنتج غير ظاهر للعملاء بعد", closePreview: "إغلاق المعاينة", noImage: "لم يتم اختيار صورة",     variantsRequired: "يحتاج كل خيار إلى رمز وسعر صالحين للنشر. أضف صورة عامة واحدة على الأقل للمنتج.", variantSkuRequired: "يحتاج كل خيار إلى رمز.", variantPriceRequired: "يحتاج كل خيار إلى سعر صالح.", productImageRequired: "يحتاج المنتج إلى صورة عامة واحدة على الأقل.", uploadError: "فشل تحميل الصورة. تحقق من النوع والحجم.", genericError: "تعذر الحفظ. تحقق من الحقول وحاول مرة أخرى.", saved: "تم حفظ التغييرات.", publishNotice: "تم نشر المنتج.", unpublishNotice: "تمت إزالة المنتج من المتجر.", loading: "جارٍ تحميل بيانات المنتج…", inactiveCategory: "هذه الفئة غير نشطة. فعّلها قبل النشر.", trueLabel: "نعم", falseLabel: "لا", add: "إضافة", deleting: "جارٍ التحميل…", stockConflict: "لا يمكن أن يقل المخزون عن الكمية المحجوزة.", public: "عام", matrix: "إنشاء الخيارات من سمتين", matrixHelp: "اختر سمتين لإنشاء التراكيب الممكنة.", firstOption: "السمة الأولى", secondOption: "السمة الثانية", generate: "إنشاء التراكيب", removeVariant: "إزالة الخيار", sameOption: "تطبيق حسب السمة", optionValue: "قيمة السمة", applyGallery: "تطبيق معرض المنتج على الخيارات", basePriceLabel: "السعر الأساسي للمنتج (تومان)", basePriceHelp: "السعر الافتراضي لجميع الخيارات. الخيارات بدون سعر مخصص تستخدم هذه القيمة.", sizeRange: "إنشاء خيارات من اللون والمقاس", sizeRangeHelp: "حدد سمة اللون والمقاس، ثم اضبط نطاق المقاس العددي والخطوة.", sizeDefinition: "سمة المقاس", colorDefinition: "سمة اللون", sizeStart: "بداية المقاس", sizeEnd: "نهاية المقاس", sizeStep: "خطوة المقاس", previewGeneration: "معاينة التراكيب", generateVariants: "إنشاء التراكيب", variantsToCreate: "تراكيب جديدة", existingVariants: "تراكيب موجودة", previewErrors: "أخطاء المعاينة", applyAll: "تطبيق على الجميع", clearPrice: "استخدام السعر الأساسي", groupBy: "تجميع حسب", expandAll: "توسيع الجميع", collapseAll: "طي الجميع", bulkSetAvailable: "جعلها متاحة", bulkSetUnavailable: "تعطيل للبيع", bulkActions: "إجراءات دستهية", variantCount: "خيارات", effectivePrice: "السعر الفعال", halfSize: "نصف", fullSize: "كامل", sizeUnit: "الحجم", halfStep: "0.5", singleStep: "1", doubleStep: "2", tripleStep: "3", generating: "جارٍ الإنشاء...", variantLimit: "أقصى 100 خيار مسموح.", noVariants: "لم يتم تعريف أي خيارات.", collapse: "طي",     expand: "توسيع", selectAll: "تحديد الكل", clearSelection: "إلغاء التحديد", noColorDef: "لإنشاء تلقائي، يجب تعريف سمة اللون والمقاس.", variants: "خيارات",
    halfStepLabel: "0.5 (نصف)", singleStepLabel: "1 (كامل)", doubleStepLabel: "2 (مزدوج)", tripleStepLabel: "3 (ثلاثي)",
  },
} as const;

function newVariant(definitions: Definition[]): VariantDraft {
  return { galleryMode: "INHERIT", name: "", sku: "", price: "", inventory: "0", reservedQuantity: 0, allowBackOrder: false, manuallyUnavailable: false, options: Object.fromEntries(definitions.filter((definition) => definition.scope === "VARIANT_OPTION").map((definition) => [definition.id, ""])), imageIds: [] };
}

function restoreVariants(variants: VariantRecord[]): VariantDraft[] {
  return variants.map((variant) => ({
    galleryMode: variant.galleryMode ?? (variant.imageIds.length ? "OVERRIDE" : "INHERIT"),
    id: variant.id, name: variant.name ?? "", sku: variant.sku ?? "",
    price: variant.price === null ? "" : String(variant.price),
    inventory: String(variant.inventory), reservedQuantity: variant.reservedQuantity,
    allowBackOrder: variant.allowBackOrder, manuallyUnavailable: variant.manuallyUnavailable,
    options: Object.fromEntries(variant.options.map((option) => [option.definitionId, String(option.value)])),
    imageIds: variant.imageIds ?? [],
  }));
}

type ColorGallery = GallerySettingsInput["colors"][number];
function galleryEditor(product: ProductRecord, definitions: Definition[]) {
  const variants = restoreVariants(product.variants);
  const color = findRetailOptionDefinition(definitions.filter(def => def.scope === "VARIANT_OPTION"), variants, "color");
  if (product.gallerySettings) return { colors: product.gallerySettings.colors, variants };
  const colors: ColorGallery[] = [];
  if (color) for (const value of [...new Set(variants.map(variant => variant.options[color.id]).filter(Boolean))]) {
    const matching = variants.filter(variant => variant.options[color.id] === value);
    const inferred = inferColorGallery(matching);
    colors.push({ definitionId: color.id, value, imageIds: inferred.imageIds });
    for (const variant of matching) variant.galleryMode = inferred.overrideIds.includes(variant.id!) ? "OVERRIDE" : "INHERIT";
  }
  return { colors, variants };
}
function recordSnapshot(product: ProductRecord, definitions: Definition[]) {
  const gallery = galleryEditor(product, definitions);
  return retailEditorSnapshot({ basePrice: product.basePrice > 0 ? String(product.basePrice) : "", colorGalleries: gallery.colors, appearance: product.gallerySettings?.appearance ?? {}, appearanceGroups: product.gallerySettings?.appearanceGroups ?? [], variantAppearances: product.gallerySettings?.variantAppearances ?? [], trackInventory: product.trackInventory, name: product.name, brand: product.brand ?? "", slug: product.slug ?? "", description: product.description ?? "", categoryId: product.category.id, categoryIds: product.categoryIds ?? [product.category.id], tagText: (product.tags ?? []).map((tag) => tag.name).join(", "), attributes: Object.fromEntries(product.attributes.map((attribute) => [attribute.definitionId, String(attribute.value)])), variants: gallery.variants, selectedImageIds: product.imageIds });
}

function valueFromInput(definition: Definition, value: string): string | number | boolean {
  if (definition.valueType === "NUMBER") return Number(value);
  if (definition.valueType === "BOOLEAN") return value === "true";
  return value;
}

function allowedValues(definition: Definition): string[] {
  return Array.isArray(definition.allowedValues) ? definition.allowedValues.filter((value): value is string => typeof value === "string") : [];
}

function effectiveVariantPrice(variant: VariantDraft, basePrice: number): string {
  if (variant.price === "") return String(basePrice);
  return variant.price;
}

function ErrorMessage({ text }: { text: string }) { return text ? <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{text}</p> : null; }

function friendlyError(message: string, locale: Locale, fallback: string, stockMessage: string, publishMessage: string) {
  const normalized = message.toLocaleLowerCase();
  if (normalized.includes("sku") && (normalized.includes("unique") || normalized.includes("duplicate") || normalized.includes("already"))) {
    return locale === "fa" ? "این شناسه کالا قبلاً استفاده شده و ممکن است به تاریخچه گونه حذف‌شده تعلق داشته باشد. برای گونه جدید شناسه دیگری انتخاب کنید." : locale === "ar" ? "رمز المنتج مستخدم بالفعل وقد يكون محفوظًا في سجل خيار محذوف. اختر رمزًا آخر للخيار الجديد." : "That SKU is already in use and may be retained by a deleted variant's history. Choose a different SKU for the new variant.";
  }
  if (normalized.includes("reserved stock") || normalized.includes("reservedquantity")) {
    return locale === "fa" ? "این گونه موجودی رزروشده دارد و حذف نمی‌شود. ابتدا رزرو را تعیین تکلیف کنید یا گونه را غیرفعال کنید." : locale === "ar" ? "هذا الخيار لديه مخزون محجوز ولا يمكن حذفه. عالج الحجز أولاً أو عطّل الخيار للبيع." : "This variant has reserved stock and cannot be deleted. Resolve its reservations first or mark it unavailable for purchase.";
  }
  if ((normalized.includes("order") || normalized.includes("payment")) && (normalized.includes("progress") || normalized.includes("pending"))) {
    return locale === "fa" ? "برای این گونه سفارش یا پرداخت در جریان است. ابتدا آن را تعیین تکلیف کنید یا گونه را برای خرید غیرفعال کنید." : locale === "ar" ? "هناك طلب أو دفعة قيد المعالجة لهذا الخيار. عالجها أولاً أو عطّل الخيار للبيع." : "An order or payment is still in progress for this variant. Resolve it first or mark the variant unavailable for purchase.";
  }
  if (normalized.includes("product variants changed") || normalized.includes("concurrently") || normalized.includes("reload the product before deleting")) {
    return locale === "fa" ? "گونه‌های محصول هم‌زمان تغییر کرده‌اند. محصول را دوباره بارگذاری و فهرست حذف را بازبینی کنید." : locale === "ar" ? "تغيرت خيارات المنتج بالتزامن. أعد تحميل المنتج وراجع عمليات الحذف." : "The product variants changed while you were editing. Reload the product and review the deletions again.";
  }
  if (normalized.includes("last purchasable variant") || normalized.includes("requires unpublishing")) {
    return locale === "fa" ? "برای حذف آخرین گونه قابل خرید، گزینه خارج‌کردن محصول از انتشار را در پنجره تأیید انتخاب کنید." : locale === "ar" ? "لحذف آخر خيار قابل للشراء، اختر إلغاء نشر المنتج في نافذة التأكيد." : "Deleting the last purchasable variant requires selecting the unpublish option in the confirmation dialog.";
  }
  if ((normalized.includes("stock") || normalized.includes("inventory")) && (normalized.includes("reserved") || normalized.includes("below"))) return stockMessage;
  if (normalized.includes("image") && (normalized.includes("public") || normalized.includes("store") || normalized.includes("belong") || normalized.includes("owned"))) {
    return locale === "fa" ? "تصویر انتخابی عمومی یا متعلق به همین فروشگاه نیست. از گالری فروشگاه تصویر دیگری انتخاب کنید." : locale === "ar" ? "الصورة المختارة غير عامة أو لا تنتمي إلى هذا المتجر. اختر صورة أخرى من المعرض." : "The selected image is private or belongs to another store. Choose an image from this store's gallery.";
  }
  if (normalized.includes("option") && (normalized.includes("duplicate") || normalized.includes("only once"))) {
    return locale === "fa" ? "برای هر ویژگی گونه فقط یک مقدار وارد کنید." : locale === "ar" ? "أدخل قيمة واحدة فقط لكل سمة خيار." : "Each variant option can be set only once.";
  }
  if (normalized.includes("sku")) return locale === "fa" ? "هر نوع باید شناسه کالا (SKU) داشته باشد." : locale === "ar" ? "يحتاج كل خيار إلى رمز." : "Each variant needs a SKU.";
  if (normalized.includes("image")) return publishMessage;
  return fallback;
}

export function RetailProductEditor({ locale, productId }: { locale: Locale; productId?: string }) {
  const router = useRouter();
  const { organizationMembership } = useAuth();
  const profile = catalogProfile(organizationMembership?.organizationVertical);
  const singleDimension = profile !== "fashion";
  const t = strings[locale];
  const rtl = locale === "fa" || locale === "ar";
  const [definitions, setDefinitions] = useState<Definition[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [colorGalleries, setColorGalleries] = useState<ColorGallery[]>([]);
  const [appearanceSettings, setAppearanceSettings] = useState<ProductAppearanceSettings>({});
  const [picker, setPicker] = useState<{ kind: "product" } | { kind: "color"; key: string } | { kind: "variant"; index: number } | null>(null);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [selectedImageIds, setSelectedImageIds] = useState<string[]>([]);
  const [legacyImageUrl, setLegacyImageUrl] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [tagText, setTagText] = useState("");
  const [attributes, setAttributes] = useState<Record<string, string>>({});
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [variantRevision, setVariantRevision] = useState<string | null>(null);
  const [pendingDeletes, setPendingDeletes] = useState<Array<PendingVariantDeletion<VariantDraft>>>([]);
  const [deleteRequest, setDeleteRequest] = useState<{ indices: number[]; label: string } | null>(null);
  const [lastVariantUnpublish, setLastVariantUnpublish] = useState(false);
  const [unpublishWithDeletion, setUnpublishWithDeletion] = useState(false);
  const [published, setPublished] = useState(false);
  const [trackInventory, setTrackInventory] = useState(true);
  const [loadedInventory, setLoadedInventory] = useState<Record<string, string>>({});
  const [loadedVariants, setLoadedVariants] = useState<VariantDraft[]>([]);
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [savedState, setSavedState] = useState<string | null>(null);

  const [detailIndex, setDetailIndex] = useState<number | null>(null);
  const [showDetails, setShowDetails] = useState(!productId);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [groupDefinitionId, setGroupDefinitionId] = useState<string>("");
  const [selectedVariantIds, setSelectedVariantIds] = useState<Set<string>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  const [genColorDef, setGenColorDef] = useState<string>("");
  const [genSizeDef, setGenSizeDef] = useState<string>("");
  const [genSizeStart, setGenSizeStart] = useState("");
  const [genSizeEnd, setGenSizeEnd] = useState("");
  const [genSizeStep, setGenSizeStep] = useState<0.5 | 1 | 2 | 3>(1);
  const [genStandardSizes, setGenStandardSizes] = useState<string>("");
  const [genSizeMode, setGenSizeMode] = useState<"RANGE" | "STANDARD">("RANGE");
  const [genColors, setGenColors] = useState<string>("");
  const [genInventory, setGenInventory] = useState("0");
  const [genBackOrder, setGenBackOrder] = useState(false);
  const [genPrice, setGenPrice] = useState("");
  const [genPreview, setGenPreview] = useState<null | { signature: string; canCreate: number; existing: number; errors: string[]; items: Array<{ name: string | null; sku: string | null; price: number | null }>; drafts?: VariantDraft[] }>(null);
  const [genBusy, setGenBusy] = useState(false);

  const editorState = retailEditorSnapshot({ basePrice, colorGalleries, appearance: appearanceSettings.appearance ?? {}, appearanceGroups: appearanceSettings.appearanceGroups ?? [], variantAppearances: appearanceSettings.variantAppearances ?? [], trackInventory, name, brand, slug, description, categoryId, categoryIds, tagText, attributes, variants, selectedImageIds });
  const unsaved = savedState !== null && savedState !== editorState;
  const leaveWarning = locale === "fa" ? "تغییرات ذخیره نشده‌اند. بدون ذخیره خارج می‌شوید؟" : locale === "ar" ? "لم يتم حفظ التغييرات. هل تريد المغادرة؟" : "You have unsaved changes. Leave without saving?";

  useEffect(() => {
    if (!unsaved) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const beforeNavigate = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.href === window.location.href || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      if (!window.confirm(leaveWarning)) { event.preventDefault(); event.stopPropagation(); }
    };
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    const beforeHistoryNavigate = (event: Event & { navigationType?: string }) => {
      if (event.navigationType === "traverse" && event.cancelable && !window.confirm(leaveWarning)) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", beforeNavigate, true);
    navigation?.addEventListener("navigate", beforeHistoryNavigate);
    return () => { window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", beforeNavigate, true); navigation?.removeEventListener("navigate", beforeHistoryNavigate); };
  }, [unsaved, leaveWarning]);

  const productAttributeDefinitions = useMemo(() => definitions.filter((definition) => definition.scope === "PRODUCT"), [definitions]);
  const optionDefinitions = useMemo(() => definitions.filter((definition) => definition.scope === "VARIANT_OPTION"), [definitions]);
  const numberBasePrice = basePrice === "" ? null : Number(basePrice);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setBusy(true);
      setSavedState(null); setGenPreview(null);
      setNotice("");
      setPreview(false);
      setError("");
      try {
        const requests = ["/api/dashboard/retail/attributes", "/api/dashboard/retail/categories", "/api/dashboard/retail/context"].map((url) => fetch(url, { credentials: "same-origin" }));
        if (productId) requests.push(fetch(`/api/dashboard/retail/catalog/${productId}`, { credentials: "same-origin" }));
        const responses = await Promise.all(requests);
        const payloads = await Promise.all(responses.map((response) => response.json()));
        if (responses.some((response) => !response.ok)) throw new Error("load-failed");
        if (cancelled) return;
        const [definitionData, categoryData, contextData, productData] = payloads;
        const defs: Definition[] = definitionData.definitions ?? [];
        setDefinitions(defs);
        const loadedVariants = productData?.product ? restoreVariants((productData.product as ProductRecord).variants) : [];
        const optionDefs = defs.filter(def => def.scope === "VARIANT_OPTION");
        setGenColorDef(findRetailOptionDefinition(optionDefs, loadedVariants, "color")?.id ?? "");
        setGenSizeDef(findRetailOptionDefinition(optionDefs, loadedVariants, "size")?.id ?? "");
        setCategories(categoryData.categories ?? []);
        setImages([]); setPicker(null);
        setOrganizationSlug(contextData.organizationSlug ?? "");
        if (productData?.product) {
          const product = productData.product as ProductRecord;
          setVariantRevision(product.variantRevision);
          setPendingDeletes([]); setDeleteRequest(null); setLastVariantUnpublish(false); setUnpublishWithDeletion(false);
          setSavedState(recordSnapshot(product, defs));
          setColorGalleries(galleryEditor(product, defs).colors);
          setAppearanceSettings({ appearance: product.gallerySettings?.appearance ?? undefined, appearanceGroups: product.gallerySettings?.appearanceGroups ?? undefined, variantAppearances: product.gallerySettings?.variantAppearances ?? undefined });
          setName(product.name);
          setBrand(product.brand ?? "");
          setSlug(product.slug ?? "");
          setDescription(product.description ?? "");
          setBasePrice(product.basePrice > 0 ? String(product.basePrice) : "");
          setCategoryId(product.category.id);
          setCategoryIds(product.categoryIds ?? [product.category.id]);
          setTagText((product.tags ?? []).map((tag) => tag.name).join(", "));
          setPublished(product.isActive);
          setTrackInventory(product.trackInventory);
          setLoadedInventory(Object.fromEntries(product.variants.map(v => [v.id, String(v.inventory)])));
          setAttributes(Object.fromEntries(product.attributes.map((attribute) => [attribute.definitionId, String(attribute.value)])));
          setImages((current) => {
            const merged = new Map(current.map((image) => [image.id, image]));
            for (const image of [...product.images, ...product.variants.flatMap(variant => variant.images), ...(product.galleryMedia ?? []), ...(product.appearanceMedia ?? [])]) merged.set(image.id, image);
            return [...merged.values()];
          });
          setSelectedImageIds(product.imageIds);
          setLegacyImageUrl(product.legacyImageUrl ?? null);
          setVariants(galleryEditor(product, defs).variants);
          setLoadedVariants(galleryEditor(product, defs).variants);
        } else {
          setVariantRevision(null); setPendingDeletes([]); setDeleteRequest(null); setLastVariantUnpublish(false); setUnpublishWithDeletion(false);
          setName(""); setBrand(""); setSlug(""); setDescription(""); setBasePrice("");
          setCategoryId(""); setCategoryIds([]); setTagText(""); setAttributes({}); setPublished(false); setTrackInventory(true); setLoadedInventory({});
          const initialVariants = [newVariant(defs)];
          setVariants(initialVariants); setColorGalleries([]); setAppearanceSettings({});
          setSavedState(retailEditorSnapshot({ basePrice: "", colorGalleries: [], appearance: {}, appearanceGroups: [], variantAppearances: [], trackInventory: true, name: "", brand: "", slug: "", description: "", categoryId: "", categoryIds: [], tagText: "", attributes: {}, variants: initialVariants, selectedImageIds: [] }));
          setSelectedImageIds([]);
          setLegacyImageUrl(null);
        }
      } catch {
        if (!cancelled) setError(t.genericError);
      } finally {
        if (!cancelled) setBusy(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [productId, t.genericError, reloadVersion]);

  const groupedVariants = useMemo(() => {
    if (!groupDefinitionId) return [{ key: "ungrouped", label: "", variants: variants }];
    const def = optionDefinitions.find((d) => d.id === groupDefinitionId);
    if (!def) return [{ key: "ungrouped", label: "", variants: variants }];
    const groups = new Map<string, VariantDraft[]>();
    const ungrouped: VariantDraft[] = [];
    for (const variant of variants) {
      const colorValue = variant.options[def.id];
      if (colorValue) {
        const gk = colorGroupKey(def.id, colorValue);
        if (!groups.has(gk)) groups.set(gk, []);
        groups.get(gk)!.push(variant);
      } else ungrouped.push(variant);
    }
    const result = Array.from(groups.entries()).map(([key, items]) => ({ key, label: items[0]?.options[def.id] ?? "", variants: items }));
    if (ungrouped.length) result.unshift({ key: "ungrouped", label: "", variants: ungrouped });
    return result;
  }, [variants, groupDefinitionId, optionDefinitions]);

  function updateVariant(index: number, patch: Partial<VariantDraft>) {
    setVariants((current) => current.map((variant, currentIndex) => currentIndex === index ? { ...variant, ...patch } : variant));
    if (patch.manuallyUnavailable === false) setUnpublishWithDeletion(false);
  }

  function requestVariantDeletion(indices: number[], label: string) {
    const unique = [...new Set(indices)].filter(index => Number.isInteger(index) && index >= 0 && index < variants.length);
    if (!unique.length || saving) return;
    setDeleteRequest({ indices: unique, label });
    setLastVariantUnpublish(false);
  }

  function confirmVariantDeletion() {
    if (!deleteRequest || saving) return;
    const requested = new Set(deleteRequest.indices);
    const removed = variants.flatMap((variant, index) => requested.has(index) ? [{ variant, position: originalVariantPosition(index, pendingDeletes.map(entry => entry.position)) }] : []);
    if (!removed.length) { setDeleteRequest(null); return; }
    const ids = new Set(removed.flatMap(({ variant }) => variant.id ? [variant.id] : []));
    const draftIds = new Set(pendingDeletes.map(({ variant }) => variant.id).filter((id): id is string => !!id));
    if ([...ids].some(id => draftIds.has(id))) return;
    const leavesNoPurchasableVariant = published && !hasPurchasableVariant(variants.filter((_, index) => !requested.has(index)), trackInventory);
    if (leavesNoPurchasableVariant && !lastVariantUnpublish) return;
    if (leavesNoPurchasableVariant) setUnpublishWithDeletion(true);
    setPendingDeletes(current => [...current, ...removed]);
    setVariants(current => current.filter((_, index) => !requested.has(index)));
    setSelectedVariantIds(current => new Set([...current].filter(id => !ids.has(id))));
    setNotice(locale === "fa" ? "برای ثبت حذف، تغییرات را ذخیره کنید." : locale === "ar" ? "احفظ التغييرات لتطبيق عمليات الحذف." : "Save changes to apply deletions.");
    setDeleteRequest(null);
  }

  function undoPendingDeletions() {
    if (saving || !pendingDeletes.length) return;
    setVariants(current => restoreVariantDeletions(current, pendingDeletes));
    setPendingDeletes([]);
    setUnpublishWithDeletion(false);
    setNotice("");
  }

  function bulkSetUnavailable(unavailable: boolean) {
    setVariants((current) => current.map((variant) => {
      if (variant.id && selectedVariantIds.has(variant.id)) return { ...variant, manuallyUnavailable: unavailable };
      return variant;
    }));
    setSelectedVariantIds(new Set());
  }

  function toggleExpanded(key: string) {
    setExpandedGroups((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  }

  function expandAll() { setExpandedGroups(new Set(groupedVariants.map((g) => g.key))); }
  function collapseAll() { setExpandedGroups(new Set()); }

  function clearPriceOverride(index: number) {
    updateVariant(index, { price: "" });
  }

  function generationPayload() {
    return {
      colorDefinitionId: singleDimension ? undefined : genColorDef || undefined,
      sizeDefinitionId: genSizeDef || undefined,
      sizeMode: singleDimension ? "STANDARD" : genSizeMode,
      ...(!singleDimension && genSizeMode === "RANGE" ? { sizeStart: Number(genSizeStart), sizeEnd: Number(genSizeEnd), sizeStep: genSizeStep } : { standardSizes: parseRetailOptionList(genStandardSizes, true) }),
      ...(!singleDimension && genColors.trim() ? { colorValues: parseRetailOptionList(genColors) } : {}),
      ...(genPrice.trim() ? { price: Number(genPrice) } : {}),
      inventory: Number(genInventory), allowBackOrder: genBackOrder,
    };
  }
  const generationColorChoices = allowedValues(optionDefinitions.find(d => d.id === genColorDef) ?? { allowedValues: [] } as Definition);
  const generationSizeChoices = allowedValues(optionDefinitions.find(d => d.id === genSizeDef) ?? { allowedValues: [] } as Definition).sort(compareRetailSizes);
  const generationSignature = JSON.stringify({ input: generationPayload(), editorState });
  const currentGenerationPreview = genPreview?.signature === generationSignature ? genPreview : null;
  const generationBlocked = Boolean(productId && unsaved) || genBusy || saving || fileBusy;
  const generationHelp = !productId
    ? (locale === "fa" ? "ترکیب‌ها ابتدا به پیش‌نویس اضافه می‌شوند؛ برای ثبت نهایی، محصول را ذخیره کنید." : locale === "ar" ? "احفظ المنتج أولاً ثم أنشئ الخيارات." : "New combinations are added to your draft; save the product to persist them.")
    : unsaved ? (locale === "fa" ? "پیش از ساخت ترکیب‌ها، تغییرات محصول را ذخیره کنید." : locale === "ar" ? "احفظ التغييرات قبل إنشاء الخيارات." : "Save your changes before generating variants.") : "";

  async function previewVariantGeneration() {
    if (generationBlocked) return;
    const signature = generationSignature;
    setGenBusy(true); setGenPreview(null); setError("");
    try {
      if (!productId) {
        const color = optionDefinitions.find(d => d.id === genColorDef);
        const size = optionDefinitions.find(d => d.id === genSizeDef);
        if (!size || (!singleDimension && !color)) throw new Error(t.noColorDef);
        const existing = variants.filter(v => v.id || v.name || v.sku || v.price || v.inventory !== "0" || v.allowBackOrder || v.manuallyUnavailable || v.imageIds.length || Object.values(v.options).some(Boolean));
        if (singleDimension) {
          const drafts = buildSingleDimensionDrafts({ definition: size, values: parseRetailOptionList(genStandardSizes, true), existing, price: genPrice, inventory: genInventory, allowBackOrder: genBackOrder });
          setGenPreview({ signature, canCreate: drafts.length, existing: existing.length, errors: [], items: [], drafts });
          return;
        }
        if (!color) throw new Error(t.noColorDef);
        const sizes = genSizeMode === "RANGE" ? generateRetailSizeRange({ start: Number(genSizeStart), end: Number(genSizeEnd), step: genSizeStep }) : parseRetailOptionList(genStandardSizes, true);
        const drafts = buildNewRetailVariantDrafts({ colorDefinition: color, sizeDefinition: size, colors: parseRetailOptionList(genColors), sizes, existing, skuPrefix: `draft-${Date.now().toString(36)}`, price: genPrice, inventory: genInventory, allowBackOrder: genBackOrder });
        setGenPreview({ signature, canCreate: drafts.length, existing: existing.length, errors: [], items: [], drafts });
        return;
      }
      const response = await fetch(`/api/dashboard/retail/catalog/${encodeURIComponent(productId!)}/variants`, {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...generationPayload(), action: "preview" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? t.genericError);
      setGenPreview({ signature, canCreate: data.preview?.toAdd ?? 0, existing: data.preview?.existing ?? 0, errors: data.preview?.errors ?? [], items: data.preview?.canCreate ?? [] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : t.genericError); }
    finally { setGenBusy(false); }
  }

  async function generateVariants() {
    if (generationBlocked || !currentGenerationPreview?.canCreate || currentGenerationPreview.errors.length) return;
    if (!productId && currentGenerationPreview.drafts) {
      const existing = variants.filter(v => v.id || v.name || v.sku || v.price || v.inventory !== "0" || v.allowBackOrder || v.manuallyUnavailable || v.imageIds.length || Object.values(v.options).some(Boolean));
      setVariants([...existing, ...currentGenerationPreview.drafts]); setUnpublishWithDeletion(false); setGenPreview(null); setShowDetails(false);
      setNotice(locale === "fa" ? "ترکیب‌ها به پیش‌نویس اضافه شدند؛ برای ثبت نهایی ذخیره کنید." : locale === "ar" ? "أُضيفت الخيارات إلى المسودة؛ احفظ المنتج." : "Variants added to the draft. Save the product to persist them.");
      return;
    }
    setGenBusy(true); setError("");
    try {
      const response = await fetch(`/api/dashboard/retail/catalog/${encodeURIComponent(productId!)}/variants`, {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...generationPayload(), action: "generate" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? t.genericError);
      setGenPreview(null); setSelectedVariantIds(new Set()); setDetailIndex(null); setShowDetails(false);
      setReloadVersion(current => current + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t.genericError); }
    finally { setGenBusy(false); }
  }

  function buildAssignments(scope: "PRODUCT" | "VARIANT_OPTION", values: Record<string, string>) {
    return definitions.filter((definition) => definition.scope === scope && values[definition.id] !== undefined && values[definition.id] !== "").map((definition) => ({ definitionId: definition.id, value: valueFromInput(definition, values[definition.id]!) }));
  }

  async function saveProduct(action: "save" | "publish" | "unpublish") {
    if (saving || fileBusy) return;
    const effectiveAction = pendingWillUnpublish ? "unpublish" : action;
    setSaving(true); setError(""); setNotice("");
    try {
      if (!categoryId) throw new Error("missing-category");
      if (!numberBasePrice || numberBasePrice <= 0 || !Number.isFinite(numberBasePrice)) throw new Error(locale === "fa" ? "قیمت پایه محصول الزامی است." : locale === "ar" ? "سعر المنتج الأساسي مطلوب." : "Product base price is required.");
      if (variants.some(v => !v.inventory.trim() || !Number.isInteger(Number(v.inventory)) || Number(v.inventory) < v.reservedQuantity || Number(v.inventory) > 1_000_000_000)) throw new Error(locale === "fa" ? "موجودی باید عدد صحیح بین صفر و یک میلیارد و حداقل برابر مقدار رزروشده باشد." : locale === "ar" ? "أدخل كمية صحيحة بين صفر ومليار لا تقل عن المحجوز." : "Inventory must be an integer from zero to one billion, and at least the reserved quantity.");
      // New variants require full data on any save
      if (variants.some((variant, index) => !variants[index]?.id && (!variant.name.trim() || !variant.sku.trim() || (!variant.price && !numberBasePrice)))) throw new Error(t.variantsRequired);
      // Publish requires full variant completeness for all variants and at least one public image
      if (action === "publish") {
        if (!variants.length && !productId) throw new Error(t.variantsRequired);
        if (variants.some((variant) => !variant.sku.trim())) throw new Error(t.variantSkuRequired);
        if (variants.some((variant) => !variant.price && !numberBasePrice)) throw new Error(t.variantPriceRequired);
        if (variants.some((variant) => !variant.name.trim())) throw new Error(t.variantsRequired);
        if (selectedImageIds.length === 0) throw new Error(t.productImageRequired);
      }
      const variantInput = variants.map((variant) => ({
        name: variant.name.trim(), sku: variant.sku.trim() || null, price: variant.price === "" ? null : Number(variant.price), inventory: Number(variant.inventory), galleryMode: variant.galleryMode, allowBackOrder: variant.allowBackOrder, manuallyUnavailable: variant.manuallyUnavailable,
        options: buildAssignments("VARIANT_OPTION", variant.options), imageIds: variant.imageIds,
      }));
      const productAttributes = buildAssignments("PRODUCT", attributes);
      const categoriesToSave = [...new Set([categoryId, ...categoryIds].filter(Boolean))];
      const tagNames = [...new Set(tagText.split(/[,،\n]/u).map((tag) => tag.trim()).filter(Boolean))];
      const persistedDeletionIds = [...new Set(pendingDeletes.flatMap(({ variant }) => variant.id ? [variant.id] : []))];
      if (persistedDeletionIds.length && !variantRevision) throw new Error(locale === "fa" ? "نسخه گونه‌های محصول در دسترس نیست. صفحه را دوباره بارگذاری کنید." : locale === "ar" ? "إصدار خيارات المنتج غير متاح. أعد تحميل الصفحة." : "The variant revision is unavailable. Reload the product before saving deletions.");
      const activeVariantIds = new Set(variants.flatMap(variant => variant.id ? [variant.id] : []));
      const activeAppearanceGroups = (appearanceSettings.appearanceGroups ?? []).filter(group => definitions.some(definition => definition.id === group.definitionId && variants.some(variant => variant.options[definition.id] === group.value)));
      const activeVariantAppearances = (appearanceSettings.variantAppearances ?? []).filter(appearance => activeVariantIds.has(appearance.variantId));
      const prunedAppearanceSettings = { ...appearanceSettings, appearanceGroups: activeAppearanceGroups, variantAppearances: activeVariantAppearances };
      const gallerySettingsToSave = { version: 1 as const, productImageIds: selectedImageIds, colors: visibleColors, ...prunedAppearanceSettings };
      const payload = productId ? {
        trackInventory, gallerySettings: gallerySettingsToSave, basePrice: numberBasePrice, name, brand: brand || null, slug: slug || undefined, description: description || null, categoryId, categoryIds: categoriesToSave, tagNames, ...(!legacyImageUrl || selectedImageIds.length ? { imageIds: selectedImageIds } : {}), attributes: productAttributes,
        variantUpdates: variants.filter((variant) => variant.id).map((variant, index) => {
          const loaded = loadedVariants.find(lv => lv.id === variant.id);
          const input = variantInput[index];
          const fields: Record<string, unknown> = { id: variant.id! };
          if (!loaded || variant.name.trim() !== loaded.name) fields.name = variant.name.trim();
          if (!loaded || (variant.sku.trim() || null) !== (loaded.sku || null)) fields.sku = variant.sku.trim() || null;
          const vp = variant.price === "" ? null : Number(variant.price);
          const lp = loaded ? (loaded.price === "" ? null : Number(loaded.price)) : null;
          if (!loaded || vp !== lp) fields.price = vp;
          if (!loaded || variant.inventory !== loaded.inventory) fields.inventory = Number(variant.inventory);
          if (!loaded || variant.allowBackOrder !== loaded.allowBackOrder) fields.allowBackOrder = variant.allowBackOrder;
          if (!loaded || variant.manuallyUnavailable !== loaded.manuallyUnavailable) fields.manuallyUnavailable = variant.manuallyUnavailable;
          if (!loaded || variant.galleryMode !== loaded.galleryMode) fields.galleryMode = variant.galleryMode;
          if (!loaded || JSON.stringify(variant.options) !== JSON.stringify(loaded.options)) fields.options = input.options;
          if (!loaded || JSON.stringify(variant.imageIds) !== JSON.stringify(loaded.imageIds)) fields.imageIds = variant.imageIds;
          return fields;
        }),
        newVariants: variantInput.filter((_, index) => !variants[index]?.id),
        ...(persistedDeletionIds.length ? { deletedVariantIds: persistedDeletionIds, expectedVariantRevision: variantRevision } : {}),
        ...(action === "publish" ? { isActive: true } : effectiveAction === "unpublish" ? { isActive: false } : {}),
      } : {
        trackInventory, gallerySettings: gallerySettingsToSave, basePrice: numberBasePrice, name, brand: brand || null, slug: slug || undefined, description: description || null, categoryId, categoryIds: categoriesToSave, tagNames, imageIds: selectedImageIds, attributes: productAttributes,
        variants: variantInput,
      };
      const response = await fetch(productId ? `/api/dashboard/retail/catalog/${productId}` : "/api/dashboard/retail/catalog", { method: productId ? "PATCH" : "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(friendlyError(data.error ?? "", locale, t.genericError, t.stockConflict, t.productImageRequired));
      if (!productId) {
        const createdId = data.product.id as string;
        router.replace(`/${locale}/dashboard/retail-catalog/${createdId}`);
        return;
      }
      const updated = data.product as ProductRecord;
      setName(updated.name); setBrand(updated.brand ?? ""); setDescription(updated.description ?? "");
      setBasePrice(updated.basePrice > 0 ? String(updated.basePrice) : "");
      setCategoryId(updated.category.id);
      setCategoryIds(updated.categoryIds ?? [updated.category.id]);
      setTagText((updated.tags ?? []).map((tag) => tag.name).join(", "));
      setAttributes(Object.fromEntries(updated.attributes.map((attribute) => [attribute.definitionId, String(attribute.value)])));
      setSelectedImageIds(updated.imageIds);
      setVariants(galleryEditor(updated, definitions).variants);
      setLoadedVariants(galleryEditor(updated, definitions).variants);
      setColorGalleries(galleryEditor(updated, definitions).colors);
      setAppearanceSettings({ appearance: updated.gallerySettings?.appearance ?? undefined, appearanceGroups: updated.gallerySettings?.appearanceGroups ?? undefined, variantAppearances: updated.gallerySettings?.variantAppearances ?? undefined });
      setSlug(updated.slug ?? "");
      setSavedState(recordSnapshot(updated, definitions)); setGenPreview(null);
      setPublished(updated.isActive);
      setVariantRevision(updated.variantRevision); setPendingDeletes([]); setUnpublishWithDeletion(false);
      setTrackInventory(updated.trackInventory);
      setLoadedInventory(Object.fromEntries(updated.variants.map(v => [v.id, String(v.inventory)])));
      setNotice(action === "publish" ? t.publishNotice : effectiveAction === "unpublish" ? t.unpublishNotice : pendingDeletes.length ? (locale === "fa" ? "حذف گونه‌ها ثبت شد." : locale === "ar" ? "تم حفظ حذف الخيارات." : "Variant deletions saved.") : t.saved);
      if (action === "publish") setPreview(false);
      if (effectiveAction === "unpublish") setPreview(true);
      router.refresh();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : t.genericError;
      setError(message === "missing-category" ? t.category : message || t.genericError);
    } finally { setSaving(false); }
  }

  const imageById = useMemo(() => new Map(images.map(image => [image.id, image])), [images]);
  const deleteWouldLeaveNoPurchasable = !!deleteRequest && published && !hasPurchasableVariant(variants.filter((_, index) => !deleteRequest.indices.includes(index)), trackInventory);
  const pendingWillUnpublish = unpublishWithDeletion && pendingDeletes.length > 0 && !hasPurchasableVariant(variants, trackInventory);
  const assignedImages = (ids: string[]) => ids.flatMap(id => imageById.has(id) ? [imageById.get(id)!] : []);
  const colorDefinition = optionDefinitions.find(def => colorGalleries.some(group => group.definitionId === def.id)) ?? findRetailOptionDefinition(optionDefinitions, variants, "color");
  const colorValues = colorDefinition ? [...new Set(variants.map(variant => variant.options[colorDefinition.id]).filter(Boolean))] : [];
  const visibleColors = colorDefinition ? colorValues.map(value => colorGalleries.find(group => group.definitionId === colorDefinition.id && group.value === value) ?? { definitionId: colorDefinition.id, value, imageIds: [] }) : [];
  function changeGallery(target: NonNullable<typeof picker>, ids: string[]) {
    if (target.kind === "product") setSelectedImageIds(ids);
    else if (target.kind === "variant") updateVariant(target.index, { galleryMode: "OVERRIDE", imageIds: ids });
    else {
      const group = visibleColors.find(color => colorGroupKey(color.definitionId, color.value) === target.key);
      if (group) setColorGalleries(current => [...current.filter(color => colorGroupKey(color.definitionId, color.value) !== target.key), { ...group, imageIds: ids }]);
    }
  }
  function galleryIds(target: NonNullable<typeof picker>) {
    return target.kind === "product" ? selectedImageIds : target.kind === "variant" ? variants[target.index]?.imageIds ?? [] : visibleColors.find(color => colorGroupKey(color.definitionId, color.value) === target.key)?.imageIds ?? [];
  }
  async function uploadToGallery(target: NonNullable<typeof picker>, files: File[]) {
    if (galleryIds(target).length + files.length > 20) { setError(locale === "fa" ? "حداکثر ۲۰ تصویر در هر گالری مجاز است." : "Maximum 20 images per gallery."); return; }
    setFileBusy(true); setError("");
    try {
      const uploads: ImageItem[] = [];
      for (const file of files) {
        const form = new FormData(); form.set("file", file);
        const response = await fetch("/api/dashboard/retail/media", { method: "POST", credentials: "same-origin", body: form });
        const data = await response.json(); if (!response.ok) throw new Error(t.uploadError); uploads.push(data.image as ImageItem);
      }
      setImages(current => [...new Map([...current, ...uploads].map(image => [image.id, image])).values()]);
      changeGallery(target, [...galleryIds(target), ...uploads.map(image => image.id)]);
    } catch { setError(t.uploadError); throw new Error(t.uploadError); }
    finally { setFileBusy(false); }
  }
  const selectedImages = assignedImages(selectedImageIds);

  if (busy) return <main className="p-6" dir={rtl ? "rtl" : "ltr"}><p>{t.loading}</p></main>;

  return (
    <main className="min-w-0 space-y-5 p-4 lg:p-6" dir={rtl ? "rtl" : "ltr"} lang={locale}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><Link href={`/${locale}/dashboard/retail-catalog`} className="mb-2 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />{t.back}</Link><h1 className="text-2xl font-bold">{productId ? t.titleEdit : t.titleNew}</h1><p className="mt-1 text-sm text-muted-foreground">{t.intro}</p></div>
        {productId && <Link href={`/${locale}/dashboard/products/${encodeURIComponent(productId)}?legacy=1`} className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted">{locale === "fa" ? "ابزارهای تکمیلی محصول" : locale === "ar" ? "أدوات إضافية للمنتج" : "Additional product tools"}</Link>}
        {published && organizationSlug && <Link href={`/${locale}/${encodeURIComponent(organizationSlug)}/shop`} target="_blank" rel="noreferrer" className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted"><Store className="me-2 inline size-4" />{t.storeLink}</Link>}
      </header>
      <ErrorMessage text={error} />
      {notice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-800 dark:text-emerald-200">{notice}</p>}
      {!published && <div className="rounded-lg border border-amber-400/50 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/20 dark:text-amber-100">{t.draft}</div>}
      {productId && variants.length === 0 && <p role="status" className="rounded-lg border border-amber-400/50 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/20 dark:text-amber-100">{locale === "fa" ? "اطلاعات خرید این محصول قدیمی هنوز تکمیل نشده است. تصویر و مشخصات را می‌توانید ذخیره کنید؛ برای فعال شدن خرید، گونه‌های واقعی رنگ و سایز را با شناسه کالا، قیمت و موجودی دقیق وارد کنید." : locale === "ar" ? "بيانات شراء هذا المنتج القديم غير مكتملة. يمكنك حفظ الصور والتفاصيل؛ أضف خيارات حقيقية مع الرمز والسعر والمخزون لتمكين الشراء." : "This legacy product has no purchase options yet. You can save images and details; add real variants with accurate SKU, price and stock before enabling purchases."}</p>}

      <div className={`grid min-w-0 items-start gap-5 ${preview ? "xl:grid-cols-[minmax(0,1fr)_360px]" : ""}`}>
        <fieldset disabled={saving || fileBusy || genBusy} className="min-w-0 space-y-5 border-0 p-0">
          <section className="space-y-3 rounded-xl border bg-card p-4" aria-labelledby="inventory-policy-title">
            <h2 id="inventory-policy-title" className="font-semibold">{locale === "fa" ? "سیاست موجودی" : locale === "ar" ? "سياسة المخزون" : "Inventory policy"}</h2>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" checked={trackInventory} onChange={event => setTrackInventory(event.target.checked)} />{locale === "fa" ? "کنترل موجودی محصول" : locale === "ar" ? "تتبع مخزون المنتج" : "Track product inventory"}</label>
            <p role="status" className={`rounded-lg p-3 text-sm ${trackInventory ? "bg-emerald-50 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100" : "bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"}`}>
              {locale === "fa" ? (trackInventory ? "کنترل موجودی فعال است: خرید بر اساس موجودی هر گونه و مقدار رزروشده بررسی می‌شود. برای جلوگیری از فروش بیش از موجودی، پذیرش سفارش در نبود موجودی را برای گونه‌ها خاموش نگه دارید." : "کنترل موجودی خاموش است: فروش به تعداد ثبت‌شده محدود نمی‌شود و خرید موجودی را کم نمی‌کند. تعداد هر گونه همچنان قابل ویرایش است؛ عدد صفر به‌تنهایی فروش را متوقف نمی‌کند.") : locale === "ar" ? (trackInventory ? "يُفحص مخزون كل خيار والكمية المحجوزة. عطّل الطلب عند نفاد المخزون لمنع البيع الزائد." : "البيع غير محدود بالكميات المسجلة ولا ينقص المخزون. الصفر لا يوقف البيع.") : (trackInventory ? "Purchases check each variant's stock and reservations. Keep back-ordering off to prevent overselling." : "Sales are not limited by recorded quantities and do not decrement stock. Zero does not stop sales.")}
            </p>
            <p className="text-xs text-muted-foreground">{locale === "fa" ? "تغییر این گزینه تعداد موجودی را تغییر نمی‌دهد. فقط تعداد واقعی و تأییدشده هر گونه را وارد کنید؛ تغییرات پس از ذخیره اعمال می‌شوند." : locale === "ar" ? "تغيير السياسة لا يغير الكميات. أدخل الأعداد الفعلية؛ تُطبق التغييرات بعد الحفظ." : "Changing this policy does not change quantities. Enter confirmed counts; changes apply after saving."}</p>
          </section>
          <section className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium"><span>{t.name}</span><input required minLength={2} maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5" /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>{t.brand}</span><input maxLength={160} value={brand} onChange={(event) => setBrand(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5" /></label>
            <label className="space-y-1.5 text-sm font-medium"><span>{t.slug}</span><input maxLength={100} value={slug} onChange={(event) => setSlug(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5" /></label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2"><span>{t.basePriceLabel}</span><input required type="number" min="0.01" step="0.01" max="9999999999.99" value={basePrice} onChange={(event) => setBasePrice(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5" /><p className="text-xs text-muted-foreground">{t.basePriceHelp}</p></label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2"><span>{t.description}</span><textarea maxLength={5000} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5" /></label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2"><span>{t.category}</span><select required value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setCategoryIds((current) => [...new Set([event.target.value, ...current].filter(Boolean))]); }} className="w-full rounded-lg border bg-background px-3 py-2.5"><option value="">{t.choose}</option>{categories.map((category) => <option key={category.id} value={category.id} disabled={!category.isActive}>{category.name}</option>)}</select></label>
            <fieldset className="space-y-2 sm:col-span-2"><legend className="text-sm font-medium">{t.categories}</legend><div className="grid gap-2 sm:grid-cols-2">{categories.filter((category) => category.isActive && category.id !== categoryId).map((category) => <label key={category.id} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><input type="checkbox" checked={categoryIds.includes(category.id)} onChange={() => setCategoryIds((current) => current.includes(category.id) ? current.filter((id) => id !== category.id) : [...current, category.id])} />{category.name}</label>)}</div></fieldset>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2"><span>{t.tags}</span><input value={tagText} onChange={(event) => setTagText(event.target.value)} placeholder={t.tagsHelp} className="w-full rounded-lg border bg-background px-3 py-2.5" /></label>
            {productAttributeDefinitions.length === 0 ? <p className="text-sm text-muted-foreground sm:col-span-2">{t.noDefinitions} <Link className="text-primary underline" href={`/${locale}/dashboard/retail-catalog`}>{t.back}</Link></p> : <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2"><h2 className="font-semibold sm:col-span-2">{t.productAttributes}</h2>{productAttributeDefinitions.map((definition) => <AttributeControl key={definition.id} definition={definition} locale={locale} value={attributes[definition.id] ?? ""} onChange={(value) => setAttributes((current) => ({ ...current, [definition.id]: value }))} />)}</div>}
          </section>

          <section className="space-y-5 rounded-xl border bg-card p-4">
            {legacyImageUrl && selectedImageIds.length === 0 && <p className="text-sm text-muted-foreground">{locale === "fa" ? "تصویر قدیمی حفظ می‌شود. برای مدیریت و بهینه‌سازی گالری، تصویری از کتابخانه فروشگاه انتخاب یا بارگذاری کنید." : locale === "ar" ? "ستُحفظ الصورة القديمة. اختر صورة من مكتبة المتجر أو ارفع صورة لإدارة المعرض." : "The legacy image is retained. Select or upload a store image to manage the gallery."}</p>}
            <AssignedGallery locale={locale} title={locale === "fa" ? "گالری محصول" : locale === "ar" ? "معرض المنتج" : "Product gallery"} description={locale === "fa" ? "فقط تصاویر همین محصول نمایش داده می‌شوند. تصویر نخست، تصویر اصلی است؛ انتخاب از کتابخانه فقط با تأیید شما انجام می‌شود." : locale === "ar" ? "تظهر صور هذا المنتج فقط. الصورة الأولى هي الرئيسية." : "Assigned product images only. The first image is primary."} images={selectedImages} disabled={saving || fileBusy} onChange={setSelectedImageIds} onOpenLibrary={() => setPicker({ kind: "product" })} onUpload={files => uploadToGallery({ kind: "product" }, files)} />
            {visibleColors.map(color => { const key = colorGroupKey(color.definitionId, color.value); return <div key={key} className="border-t pt-4"><AssignedGallery locale={locale} title={`${locale === "fa" ? "گالری رنگ" : locale === "ar" ? "معرض اللون" : "Color gallery"}: ${color.value}`} description={locale === "fa" ? "برای همه سایزهای این رنگ استفاده می‌شود؛ گالری‌های اختصاصی گونه‌ها حفظ می‌شوند. تغییرات پس از ذخیره اعمال می‌شوند." : locale === "ar" ? "يُستخدم عبر جميع الأحجام. يتم الحفاظ على معارض الخيارات المخصصة." : "Shared across sizes of this color; variant overrides are preserved."} images={assignedImages(color.imageIds)} disabled={saving || fileBusy} onChange={ids => changeGallery({ kind: "color", key }, ids)} onOpenLibrary={() => setPicker({ kind: "color", key })} onUpload={files => uploadToGallery({ kind: "color", key }, files)} /></div>; })}
          </section>

          <ProductAppearanceEditor locale={locale} definitions={optionDefinitions} variants={variants} images={images} value={appearanceSettings} onChange={setAppearanceSettings} onUploadingChange={setFileBusy} disabled={saving || fileBusy} />

          <details className="rounded-xl border bg-card p-4">
            <summary className="cursor-pointer py-2 font-semibold">{singleDimension ? (locale === "fa" ? "ساخت گونه‌ها از یک ویژگی" : locale === "ar" ? "إنشاء الخيارات من سمة" : "Generate variants from an attribute") : t.sizeRange}</summary>
            <p className="text-xs text-muted-foreground mb-3">{singleDimension ? (locale === "fa" ? "یک ویژگی و مقادیر آن را انتخاب کنید. برای هر مقدار یک گونه ساخته می‌شود." : locale === "ar" ? "اختر سمة وقيمها لإنشاء خيار لكل قيمة." : "Choose an attribute and its values to create one variant per value.") : t.sizeRangeHelp}</p>{generationHelp && <p role="status" className="mb-3 rounded-lg bg-muted p-3 text-sm">{generationHelp}</p>}
            {!singleDimension && !optionDefinitions.filter(d => /size|سایز|مقاس/i.test(`${d.key} ${d.label}`)).length && <p className="text-sm text-muted-foreground">{t.noColorDef}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {!singleDimension && <label className="space-y-1 text-xs font-medium">
                <span>{t.colorDefinition}</span>
                <select className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={genColorDef} onChange={(event) => setGenColorDef(event.target.value)}>
                  <option value="">{t.choose}</option>
                  {optionDefinitions.filter(d => /colou?r|رنگ/i.test(`${d.key} ${d.label}`)).map(def => <option key={def.id} value={def.id}>{def.label}</option>)}
                </select>
              </label>}
              <label className="space-y-1 text-xs font-medium">
                <span>{singleDimension ? (locale === "fa" ? "ویژگی تنوع" : locale === "ar" ? "صفة الخيار" : "Variant attribute") : t.sizeDefinition}</span>
                <select className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={genSizeDef} onChange={(event) => setGenSizeDef(event.target.value)}>
                  <option value="">{t.choose}</option>
                  {optionDefinitions.filter(d => singleDimension || /size|سایز|مقاس/i.test(`${d.key} ${d.label}`)).map(def => <option key={def.id} value={def.id}>{def.label}</option>)}
                </select>
              </label>
              {!singleDimension && <label className="space-y-1 text-xs font-medium">
                <span>{locale === "fa" ? "حالت سایز" : locale === "ar" ? "نمط المقاس" : "Size mode"}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setGenSizeMode("RANGE")} className={`rounded-md border px-3 py-1.5 text-xs ${genSizeMode === "RANGE" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{t.halfSize} / {t.fullSize}</button>
                  <button type="button" onClick={() => setGenSizeMode("STANDARD")} className={`rounded-md border px-3 py-1.5 text-xs ${genSizeMode === "STANDARD" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{locale === "fa" ? "استاندارد" : locale === "ar" ? "معياري" : "Standard"}</button>
                </div>
              </label>}
              { !singleDimension && genSizeMode === "RANGE" && (
                <>
                  <label className="space-y-1 text-xs font-medium">
                    <span>{t.sizeStart}</span>
                    <input type="text" inputMode="decimal" value={formatRetailSize(genSizeStart, locale)} onChange={(event) => setGenSizeStart(retailNumericInput(event.target.value))} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span>{t.sizeEnd}</span>
                    <input type="text" inputMode="decimal" value={formatRetailSize(genSizeEnd, locale)} onChange={(event) => setGenSizeEnd(retailNumericInput(event.target.value))} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span>{t.sizeStep}</span>
                    <select className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={genSizeStep} onChange={(event) => setGenSizeStep(Number(event.target.value) as 0.5 | 1 | 2 | 3)}>
                      <option value="0.5">{t.halfStepLabel}</option>
                      <option value="1">{t.singleStepLabel}</option>
                      <option value="2">{t.doubleStepLabel}</option>
                      <option value="3">{t.tripleStepLabel}</option>
                    </select>
                  </label>
                </>
              )}
              {(singleDimension || genSizeMode === "STANDARD") && (
                <div className="space-y-2 sm:col-span-2"><div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-lg border p-2" role="group" aria-label={locale === "fa" ? "انتخاب سریع سایزها" : "Quick size selection"}>{generationSizeChoices.map(size => <button key={size} type="button" aria-pressed={parseRetailOptionList(genStandardSizes, true).includes(size)} className="min-h-9 min-w-10 rounded-md border px-2 text-xs aria-pressed:border-primary aria-pressed:bg-primary/10" onClick={() => setGenStandardSizes(current => { const values = parseRetailOptionList(current, true); return (values.includes(size) ? values.filter(value => value !== size) : [...values, size]).join(", "); })}>{formatRetailSize(size, locale)}</button>)}</div><label className="space-y-1 text-xs font-medium sm:col-span-2">
                  <span>{singleDimension ? (locale === "fa" ? "مقادیر ویژگی (با کاما جدا کنید)" : locale === "ar" ? "قيم السمات (مفصولة بفاصلة)" : "Attribute values (comma-separated)") : locale === "fa" ? "اندازه‌های استاندارد (با کاما جدا کنید)" : locale === "ar" ? "أحجام قياسية (مفصولة بفاصلة)" : "Standard sizes (comma-separated)"}</span>
                  <input className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={genStandardSizes} onChange={(event) => setGenStandardSizes(event.target.value)} placeholder={locale === "fa" ? "مثال: ۳۸، ۳۹، ۴۰، ۴۱" : "e.g. 38, 39, 40, 41"} />
                </label></div>
              )}
              <label className="space-y-1 text-xs font-medium">
                <span>{t.priceOverride}</span>
                <input type="text" inputMode="decimal" value={formatRetailSize(genPrice, locale)} onChange={(event) => setGenPrice(retailNumericInput(event.target.value))} className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder={t.priceOverridePlaceholder} />
              </label>
              {!singleDimension && <label className="space-y-1 text-xs font-medium">
                <span>{locale === "fa" ? "رنگ‌ها (با کاما جدا کنید)" : locale === "ar" ? "الألوان (مفصولة بفاصلة)" : "Colors (comma-separated)"}</span>
                <input className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder={locale === "fa" ? "مشکی، زیتونی، کرم استخوانی، آبی نفتی" : locale === "ar" ? "أسود، زيتوني" : "Black, Olive, Bone cream"} value={genColors} onChange={(event) => setGenColors(event.target.value)} /><span className="text-[11px] text-muted-foreground">{locale === "fa" ? "رنگ‌های آماده پیشنهاد هستند؛ می‌توانید نام دلخواه وارد کنید." : locale === "ar" ? "الألوان الجاهزة اقتراحات؛ يمكنك إدخال اسم مخصص." : "Preset colors are suggestions; custom names are supported."}</span>{generationColorChoices.length > 0 && <span className="flex flex-wrap gap-1.5 pt-1">{generationColorChoices.map(color => <button key={color} type="button" aria-pressed={parseRetailOptionList(genColors).includes(color)} className="min-h-9 rounded-md border px-2 text-xs aria-pressed:border-primary aria-pressed:bg-primary/10" onClick={() => setGenColors(current => { const values = parseRetailOptionList(current); return (values.includes(color) ? values.filter(value => value !== color) : [...values, color]).join(", "); })}>{color}</button>)}</span>}
              </label>}
              <label className="space-y-1 text-xs font-medium">
                <span>{t.inventory}</span>
                <input type="text" inputMode="numeric" value={formatRetailSize(genInventory, locale)} onChange={(event) => setGenInventory(retailNumericInput(event.target.value))} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={genBackOrder} onChange={(event) => setGenBackOrder(event.target.checked)} />{t.backorder}
              </label>

            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={previewVariantGeneration} disabled={generationBlocked || (!singleDimension && !genColorDef) || !genSizeDef} className="rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50">{t.previewGeneration}</button>
              {currentGenerationPreview && currentGenerationPreview.canCreate > 0 && (
                <button type="button" onClick={generateVariants} disabled={generationBlocked || Boolean(currentGenerationPreview?.errors.length)} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{genBusy ? t.generating : t.generateVariants}</button>
              )}
            </div>
            {currentGenerationPreview && (
              <div className="mt-3 rounded-lg border bg-muted/30 p-3 text-xs">
                <div className="flex justify-between"><span>{t.existingVariants}</span><span>{currentGenerationPreview.existing}</span></div>
                <div className="flex justify-between"><span>{t.variantsToCreate}</span><span className="font-semibold">{currentGenerationPreview.canCreate}</span></div>
                {currentGenerationPreview.errors.length > 0 && <div className="mt-2 text-destructive">{currentGenerationPreview.errors.map((err, i) => <p key={i}>{err}</p>)}</div>}
              </div>
            )}
          </details>

          <section className="space-y-4 rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="font-semibold">{t.variant} ({variants.length})</h2><p className="mt-1 text-xs text-muted-foreground">{t.variantsRequired}</p></div>
              <div className="flex flex-wrap items-center gap-2">
                {showDetails && variants.length > 1 && !singleDimension && (
                  <>
                    <label className="text-xs font-medium">{t.groupBy}:</label>
                    <select className="rounded-md border bg-background px-2 py-1 text-xs" value={groupDefinitionId} onChange={(event) => { setGroupDefinitionId(event.target.value); if (event.target.value) setExpandedGroups(new Set(groupedVariants.map((g) => g.key))); }}>
                      <option value="">{t.choose}</option>
                      {optionDefinitions.filter((d) => /colou?r|رنگ/i.test(`${d.key} ${d.label}`)).map((def) => <option key={def.id} value={def.id}>{def.label}</option>)}
                    </select>
                    <button type="button" onClick={expandAll} className="rounded-md border px-2 py-1 text-xs hover:bg-muted">{t.expandAll}</button>
                    <button type="button" onClick={collapseAll} className="rounded-md border px-2 py-1 text-xs hover:bg-muted">{t.collapseAll}</button>
                  </>
                )}
                <button type="button" onClick={() => { setDetailIndex(variants.length); setShowDetails(true); setVariants((current) => [...current, newVariant(definitions)]); setUnpublishWithDeletion(false); }} className="rounded-lg border px-3 py-2 text-sm hover:bg-muted"><Plus className="me-1 inline size-4" />{t.addVariant}</button>
              </div>
            </div>

            {selectedVariantIds.size > 0 && (
              <div className="flex items-center gap-2 rounded-lg bg-muted/30 px-3 py-2 text-sm">
                <span>{selectedVariantIds.size} {t.variants} {locale === "fa" ? "انتخاب شد" : locale === "ar" ? "تم الاختيار" : "selected"}</span>
                <button type="button" onClick={() => bulkSetUnavailable(false)} className="rounded-md border px-2 py-1 text-xs hover:bg-muted">{t.bulkSetAvailable}</button>
                <button type="button" onClick={() => bulkSetUnavailable(true)} className="rounded-md border px-2 py-1 text-xs hover:bg-muted">{t.bulkSetUnavailable}</button>
                <button type="button" onClick={() => setSelectedVariantIds(new Set())} className="rounded-md border px-2 py-1 text-xs hover:bg-muted">{t.clearSelection}</button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={locale === "fa" ? "نمای مدیریت تنوع‌ها" : "Variant editor view"}>
              <button type="button" aria-pressed={!showDetails} onClick={() => setShowDetails(false)} className="min-h-10 rounded-lg border px-3 text-sm">{locale === "fa" ? "جدول رنگ و سایز" : locale === "ar" ? "جدول الألوان والمقاسات" : "Color and size table"}</button>
              <button type="button" aria-pressed={showDetails} onClick={() => { setDetailIndex(null); setShowDetails(true); }} className="min-h-10 rounded-lg border px-3 text-sm">{locale === "fa" ? "ویرایش کامل تنوع‌ها" : locale === "ar" ? "تحرير الخيارات" : "Full variant editor"}</button>
            </div>
            {!showDetails && <RetailVariantMatrix variants={variants} definitions={optionDefinitions} locale={locale} basePrice={numberBasePrice ?? 0} onUpdate={updateVariant} onOpenDetails={index => { setDetailIndex(index); setShowDetails(true); }} onRequestDelete={(indices, label) => requestVariantDeletion(indices, label)} disabled={saving || fileBusy || genBusy} />}
            {showDetails && <div className="space-y-3">
              {groupedVariants.map((group) => {
                if (detailIndex !== null && !group.variants.includes(variants[detailIndex])) return null;
                const isExpanded = detailIndex !== null || expandedGroups.has(group.key) || group.key === "ungrouped";
                const groupingDefinition = optionDefinitions.find(definition => definition.id === groupDefinitionId);
                const groupingIsColor = !!groupingDefinition && findRetailOptionDefinition(optionDefinitions, variants, "color")?.id === groupingDefinition.id;
                const groupDeleteAction = groupingIsColor
                  ? (locale === "fa" ? "حذف گروه رنگ" : locale === "ar" ? "حذف مجموعة اللون" : "Delete color group")
                  : (locale === "fa" ? `حذف گروه ${groupingDefinition?.label ?? "ویژگی"}` : locale === "ar" ? `حذف مجموعة ${groupingDefinition?.label ?? "السمة"}` : `Delete ${groupingDefinition?.label ?? "option"} group`);
                const groupDeleteDescription = `${groupingDefinition?.label ?? t.groupBy}: ${group.label}`;
                return (
                  <div key={group.key} className="rounded-lg border bg-muted/10">
                    <div className="flex items-center justify-between p-3">
                      <div className="flex items-center gap-2">
                        {group.key !== "ungrouped" && (
                          <button type="button" onClick={() => toggleExpanded(group.key)} className="rounded p-1 hover:bg-muted">
                            {isExpanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                          </button>
                        )}
                        <h3 className="text-sm font-medium">{group.label || (group.key === "ungrouped" ? "" : group.label)}</h3>
                      </div>
                      {group.key !== "ungrouped" && (
                        <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{group.variants.filter(v => v.id).length} {t.variantCount}</span><button type="button" disabled={saving || fileBusy || genBusy} aria-label={`${groupDeleteAction}: ${group.label}`} onClick={() => requestVariantDeletion(group.variants.map(variant => variants.indexOf(variant)), groupDeleteDescription)} className="inline-flex min-h-9 items-center gap-1 rounded-md border border-destructive/30 px-2 text-xs text-destructive hover:bg-destructive/5 disabled:opacity-50"><Trash2 aria-hidden="true" className="size-3.5" />{t.removeVariant}</button></div>
                      )}
                    </div>
                    {(isExpanded || group.key === "ungrouped") && (
                      <div className="p-3">
                        {group.variants.map((variant) => {
                          const realIndex = variants.indexOf(variant);
                          if (detailIndex !== null && realIndex !== detailIndex) return null;
                          const effectivePrice = effectiveVariantPrice(variant, numberBasePrice ?? 0);
                          return (
                            <div key={variant.id ?? `new-${realIndex}`} className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2 xl:grid-cols-4 lg:gap-3 mb-3 last:mb-0">
                              <label className="space-y-1 text-xs font-medium">
                                <span>{t.variantName}</span>
                                <input required maxLength={200} value={variant.name} onChange={(event) => updateVariant(realIndex, { name: event.target.value })} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
                              </label>
                              <label className="space-y-1 text-xs font-medium">
                                <span>{t.sku}</span>
                                <input maxLength={100} value={variant.sku} onChange={(event) => updateVariant(realIndex, { sku: event.target.value })} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
                              </label>
                              <label className="space-y-1 text-xs font-medium xl:col-span-2">
                                <span>{t.priceOverride}</span>
                                <div className="flex items-center gap-2">
                                  <input required type="number" min="0.01" step="0.01" max="9999999999.99" value={variant.price} onChange={(event) => updateVariant(realIndex, { price: event.target.value })} className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder={t.priceOverridePlaceholder} />
                                  {variant.price === "" && numberBasePrice && (
                                    <span className="text-xs text-muted-foreground">{t.priceInherit}: {Number(numberBasePrice).toLocaleString(locale)} {locale === "fa" ? "تومان" : "Toman"}</span>
                                  )}
                                  {variant.price !== "" && (
                                    <button type="button" onClick={() => clearPriceOverride(realIndex)} className="rounded-md border px-2 py-1 text-xs hover:bg-muted">{t.clearPrice}</button>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground">{t.effectivePrice}: <span className="font-semibold">{Number(effectivePrice).toLocaleString(locale)} {locale === "fa" ? "تومان" : "Toman"}</span></p>
                              </label>
                              <label className="space-y-1 text-xs font-medium">
                                <span>{t.inventory}</span>
                                <input required type="number" min={variant.reservedQuantity} max={1_000_000_000} step="1" value={variant.inventory} onChange={(event) => updateVariant(realIndex, { inventory: event.target.value })} className="w-full rounded-md border bg-background px-3 py-2 text-sm" /><small className="block text-muted-foreground">{t.reserved}: {variant.reservedQuantity}</small>
                              </label>
                              {optionDefinitions.map((definition) => <AttributeControl key={definition.id} definition={definition} locale={locale} value={variant.options[definition.id] ?? ""} onChange={(value) => updateVariant(realIndex, { options: { ...variant.options, [definition.id]: value } })} />)}
                              <div className="space-y-2 sm:col-span-2 xl:col-span-2">
                                <label className="flex min-h-10 items-center gap-2 text-sm">
                                  <input type="checkbox" checked={variant.galleryMode === "OVERRIDE"} onChange={event => updateVariant(realIndex, { galleryMode: event.target.checked ? "OVERRIDE" : "INHERIT", ...(event.target.checked ? { imageIds: [...(visibleColors.find(group => variant.options[group.definitionId] === group.value)?.imageIds.length ? visibleColors.find(group => variant.options[group.definitionId] === group.value)!.imageIds : selectedImageIds)] } : {}) })} />
                                  {locale === "fa" ? "گالری اختصاصی این گونه" : locale === "ar" ? "معرض مخصص هذا الخيار" : "Override gallery for this variant"}
                                </label>
                                {variant.galleryMode === "OVERRIDE" ? <AssignedGallery locale={locale} title={`${t.variantImages}: ${variant.name || realIndex + 1}`} images={assignedImages(variant.imageIds)} disabled={saving || fileBusy} onChange={ids => changeGallery({ kind: "variant", index: realIndex }, ids)} onOpenLibrary={() => setPicker({ kind: "variant", index: realIndex })} onUpload={files => uploadToGallery({ kind: "variant", index: realIndex }, files)} /> : <p className="text-xs text-muted-foreground">{locale === "fa" ? "از گالری رنگ پیروی می‌کند؛ اگر رنگ گالری نداشته باشد، تصاویر محصول نمایش داده می‌شوند." : locale === "ar" ? "يتبع معرض الألوان، ويتوفق على صور المنتج." : "Uses the color gallery, falling back to the product gallery."}</p>}
                              </div>
                              <div className="flex items-center justify-between rounded-md border bg-background/30 px-3 py-2 sm:col-span-2 xl:col-span-2">
                                <label className="flex items-center gap-2 text-sm font-medium">
                                  <input type="checkbox" checked={variant.allowBackOrder} disabled={!trackInventory} onChange={(event) => updateVariant(realIndex, { allowBackOrder: event.target.checked })} />{t.backorder}
                                </label>
                                <label className="flex items-center gap-2 text-sm font-medium">
                                  <input type="checkbox" checked={variant.manuallyUnavailable} onChange={(event) => updateVariant(realIndex, { manuallyUnavailable: event.target.checked })} />{t.unavailable}
                                </label>
                              </div>
                              <button className="justify-self-start rounded-md border border-destructive/30 px-3 py-1.5 text-xs text-destructive hover:bg-destructive/5 disabled:opacity-50" disabled={saving || fileBusy || genBusy} aria-label={`${locale === "fa" ? "حذف گونه" : locale === "ar" ? "حذف الخيار" : "Delete variant"}: ${variant.name || variant.sku || realIndex + 1} · ${variant.sku || variant.id || realIndex + 1}`} type="button" onClick={() => requestVariantDeletion([realIndex], `${variant.name || variant.sku || `${t.variant} ${realIndex + 1}`} · ${variant.sku || variant.id || realIndex + 1}`)}><Trash2 aria-hidden="true" className="me-1 inline size-3.5" />{t.removeVariant}</button>
                              {variant.id && (
                                <label className="flex items-center gap-1 text-xs font-medium sm:col-span-2 xl:col-span-2">
                                  <input type="checkbox" checked={selectedVariantIds.has(variant.id)} onChange={(event) => {
                                    if (event.target.checked) setSelectedVariantIds(new Set([...selectedVariantIds, variant.id!]));
                                    else setSelectedVariantIds(new Set([...selectedVariantIds].filter((id) => id !== variant.id!)));
                                  }} />
                                  <span>{variant.id.slice(-6)}</span>
                                </label>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>}

            <p className="text-xs text-muted-foreground">{numberBasePrice ? `${variants.reduce((sum, v) => sum + Number(effectiveVariantPrice(v, numberBasePrice)), 0).toLocaleString(locale)} ${locale === "fa" ? "تومان" : "Toman"}` : ""}</p>
          </section>



          <div className="flex flex-wrap gap-2">
            {pendingDeletes.length > 0 && <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-50/60 p-3 text-sm dark:bg-amber-950/20"><span role="status">{locale === "fa" ? `برای ثبت حذف ${pendingDeletes.length} گونه، تغییرات را ذخیره کنید.` : locale === "ar" ? `احفظ التغييرات لتطبيق حذف ${pendingDeletes.length} خيار.` : `Save changes to apply ${pendingDeletes.length} pending deletion${pendingDeletes.length === 1 ? "" : "s"}.`}</span><button type="button" disabled={saving} onClick={undoPendingDeletions} className="min-h-9 rounded-md border px-3 text-sm font-medium disabled:opacity-50">{locale === "fa" ? "بازگردانی حذف‌های در انتظار" : locale === "ar" ? "التراجع عن عمليات الحذف المعلقة" : "Undo pending deletions"}</button>{pendingWillUnpublish && <span className="text-xs font-medium text-amber-900 dark:text-amber-100">{locale === "fa" ? "با ذخیره، محصول نیز از انتشار خارج می‌شود." : locale === "ar" ? "سيتم إلغاء نشر المنتج عند الحفظ." : "Saving will also unpublish this product."}</span>}</div>}
            <button disabled={saving || fileBusy || !name.trim() || !numberBasePrice} type="button" onClick={() => void saveProduct("save")} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Save className="me-2 inline size-4" />{saving ? t.deleting : productId ? t.saveChanges : t.save}</button>
            <button type="button" onClick={() => setPreview((current) => !current)} className="rounded-lg border px-4 py-2.5 text-sm font-semibold hover:bg-muted"><Eye className="me-2 inline size-4" />{preview ? t.closePreview : t.preview}</button>
            {productId && !published && <button disabled={saving || fileBusy} type="button" onClick={() => void saveProduct("publish")} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{t.publish}</button>}
            {productId && published && <button disabled={saving || fileBusy} type="button" onClick={() => void saveProduct("unpublish")} className="rounded-lg border border-amber-500/50 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-50 dark:text-amber-200">{t.unpublish}</button>}
          </div>
        </fieldset>

        {preview && <aside className="sticky top-4 overflow-hidden rounded-xl border bg-card shadow-sm"><div className="border-b bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">{t.previewBanner}</div>{selectedImages[0] ? <Image src={selectedImages[0].url} alt="" width={640} height={480} unoptimized className="aspect-[4/3] w-full object-cover" /> : <div className="grid aspect-[4/3] place-items-center bg-muted text-sm text-muted-foreground">{t.noImage}</div>}<div className="space-y-3 p-4"><h2 className="text-lg font-semibold">{name || t.titleNew}</h2><p className="whitespace-pre-wrap text-sm text-muted-foreground">{description}</p>{attributes && <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">{productAttributeDefinitions.filter((definition) => attributes[definition.id]).map((definition) => <div key={definition.id}><dt className="text-xs text-muted-foreground">{definition.label}</dt><dd>{attributes[definition.id]}{definition.displayUnit ? ` ${definition.displayUnit}` : ""}</dd></div>)}</dl>}<div className="divide-y rounded-lg border">{variants.map((variant, index) => <div key={variant.id ?? index} className="flex items-center justify-between gap-2 p-3 text-sm"><span>{variant.name || `${t.variant} ${index + 1}`}{Object.entries(variant.options).filter(([, value]) => value).map(([id, value]) => <small key={id} className="ms-2 text-muted-foreground">{optionDefinitions.find((definition) => definition.id === id)?.label}: {value}</small>)}</span><span className="font-semibold">{Number(effectiveVariantPrice(variant, numberBasePrice ?? 0)).toLocaleString(locale)} {locale === "fa" ? "تومان" : "Toman"}</span></div>)}</div><button disabled className="w-full rounded-lg bg-muted px-4 py-2 text-sm text-muted-foreground" type="button">{t.previewBanner}</button></div></aside>}
      </div>
      <Dialog open={!!deleteRequest} onOpenChange={(open) => { if (!open && !saving) { setDeleteRequest(null); setLastVariantUnpublish(false); } }}>
        <DialogContent dir={locale === "en" ? "ltr" : "rtl"} lang={locale} className="w-[calc(100%-1.25rem)] max-w-lg">
          <DialogHeader><DialogTitle>{locale === "fa" ? "تأیید حذف گونه‌ها" : locale === "ar" ? "تأكيد حذف الخيارات" : "Confirm variant deletion"}</DialogTitle><DialogDescription>{deleteRequest && (locale === "fa" ? `آیا می‌خواهید «${deleteRequest.label}» و ${deleteRequest.indices.length} ترکیب مربوط به آن را از این محصول حذف کنید؟ این تغییر پس از ذخیره ثبت می‌شود.` : locale === "ar" ? `هل تريد حذف «${deleteRequest.label}» و${deleteRequest.indices.length} من الخيارات المرتبطة بهذا المنتج؟ سيتم تطبيق التغيير عند الحفظ.` : `Delete “${deleteRequest.label}” and its ${deleteRequest.indices.length} affected variant combination${deleteRequest.indices.length === 1 ? "" : "s"}? The change is saved with the product.`)}</DialogDescription></DialogHeader>
          {deleteWouldLeaveNoPurchasable && <label className="flex items-start gap-2 rounded-md border border-amber-500/40 p-3 text-sm"><input type="checkbox" checked={lastVariantUnpublish} onChange={event => setLastVariantUnpublish(event.target.checked)} className="mt-1" /><span>{locale === "fa" ? "هم‌زمان محصول منتشرشده را از فروشگاه خارج کن" : locale === "ar" ? "إلغاء نشر المنتج من المتجر في الوقت نفسه" : "Unpublish this product too"}</span></label>}
          <DialogFooter><button type="button" disabled={saving} onClick={() => { setDeleteRequest(null); setLastVariantUnpublish(false); }} className="min-h-10 rounded-lg border px-4 py-2 text-sm">{locale === "fa" ? "لغو" : locale === "ar" ? "إلغاء" : "Cancel"}</button><button type="button" disabled={saving || (deleteWouldLeaveNoPurchasable && !lastVariantUnpublish)} onClick={confirmVariantDeletion} className="min-h-10 rounded-lg bg-destructive px-4 py-2 text-sm font-semibold text-destructive-foreground disabled:opacity-50">{locale === "fa" ? "تأیید حذف" : locale === "ar" ? "تأكيد الحذف" : "Confirm deletion"}</button></DialogFooter>
        </DialogContent>
      </Dialog>
      {picker && <RetailMediaPicker locale={locale} open onOpenChange={open => { if (!open) setPicker(null); }} selectedIds={galleryIds(picker)} disabled={saving || fileBusy} onConfirm={(ids, media) => {
        const selected = media.filter(image => ids.includes(image.id));
        setImages(current => [...new Map([...current, ...selected].map(image => [image.id, image])).values()]);
        changeGallery(picker, ids);
        const pending = selected.filter(image => image.optimized === false);
        if (pending.length) {
          setFileBusy(true);
          void (async () => {
            try {
              for (const image of pending) {
                const response = await fetch(`/api/dashboard/retail/media/${encodeURIComponent(image.id)}/optimize`, { method: "POST", credentials: "same-origin" });
                if (!response.ok || !(await response.json()).optimized) throw new Error("optimization-failed");
              }
            } catch {
              setNotice(locale === "fa" ? "تصویر انتخاب شد، اما بهینه‌سازی یکی از تصاویر انجام نشد." : locale === "ar" ? "تم الاختيار ولكن تعذر تحسين إحدى الصور." : "Image selected, but one image could not be optimized.");
            } finally { setFileBusy(false); }
          })();
        }
      }} />}
    </main>
  );
}

function AttributeControl({ definition, locale, value, onChange }: { definition: Definition; locale: Locale; value: string; onChange: (value: string) => void }) {
  const t = strings[locale];
  const id = useId();
  const options = allowedValues(definition);
  const isSize = /(?:^|[\s_-])(size|سایز|اندازه|مقاس)(?:$|[\s_-])/i.test(`${definition.key} ${definition.label}`);
  const freeformColor = definition.valueType === "ENUM" && allowsRetailFreeformColor({ key: definition.key, label: definition.label, scope: definition.scope, valueType: definition.valueType });
  if (definition.valueType === "ENUM" && !freeformColor) return <label htmlFor={id} className="space-y-1.5 text-sm font-medium"><span>{definition.label}{definition.displayUnit ? ` (${definition.displayUnit})` : ""}</span><select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5"><option value="">{t.choose}</option>{options.map((option) => <option key={option} value={option}>{isSize ? formatRetailSize(option, locale) : option}</option>)}</select></label>;
  if (freeformColor) return <label htmlFor={id} className="space-y-1.5 text-sm font-medium"><span>{definition.label}{definition.displayUnit ? ` (${definition.displayUnit})` : ""}</span><input id={id} list={`${id}-list`} type="text" value={value} maxLength={120} onChange={(event) => onChange(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5" placeholder={options[0] || t.choose} />{options.length > 0 && <datalist id={`${id}-list`}>{options.map((option) => <option key={option} value={option} />)}</datalist>}{options.length > 0 && <span className="flex flex-wrap gap-1 pt-1">{options.map((option) => <button key={option} type="button" onClick={() => onChange(option)} className="min-h-8 rounded-md border px-2 text-xs hover:bg-muted">{option}</button>)}</span>}</label>;
  return <label htmlFor={id} className="space-y-1.5 text-sm font-medium"><span>{definition.label}{definition.displayUnit ? ` (${definition.displayUnit})` : ""}</span>{definition.valueType === "BOOLEAN" ? <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5"><option value="">{t.choose}</option><option value="true">{t.trueLabel}</option><option value="false">{t.falseLabel}</option></select> : <input id={id} type={definition.valueType === "NUMBER" ? "number" : "text"} step={definition.valueType === "NUMBER" ? "any" : undefined} value={value} onChange={(event) => onChange(isSize ? retailNumericInput(event.target.value) : event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2.5" />}</label>;
}
