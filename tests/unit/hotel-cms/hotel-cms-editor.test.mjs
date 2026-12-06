import test from 'node:test';
import assert from 'node:assert/strict';
import { addTextSection, blankDraft, checkDraftMinimum, damoonSelectedAccommodationCatalog, isDamoonWebsiteScope, localized, setLocalized, withSiteDefaults } from '../../../lib/hotel-cms/hotel-cms-editor.ts';

test('blank draft is explicitly empty and cannot be submitted accidentally', () => {
  const draft = blankDraft();
  assert.deepEqual(draft.media, []);
  assert.match(checkDraftMinimum(draft), /عنوان صفحه/);
});
test('Damoon drafts seed all eight verified source categories without changing other tenants', () => {
  const site = { organizationSlug: 'damoon-hotel', propertySlug: 'damoon' };
  const catalog = blankDraft(site).content.accommodationCatalog;
  assert.deepEqual(catalog.categories.map(({ slug, kind, count }) => [slug, kind, count]), [
    ['single', 'ROOM', 3], ['double', 'ROOM', 9], ['twin', 'ROOM', 8],
    ['triple_suite', 'SUITE', 6], ['quad_suite', 'SUITE', 2], ['quint_suite', 'SUITE', 1],
    ['royal', 'SUITE', 1], ['vip', 'SUITE', 1],
  ]);
  assert.equal(catalog.categories.filter(({ kind }) => kind === 'ROOM').reduce((sum, item) => sum + item.count, 0), 20);
  assert.equal(catalog.categories.filter(({ kind }) => kind === 'SUITE').reduce((sum, item) => sum + item.count, 0), 11);
  assert.equal(blankDraft({ organizationSlug: 'another-hotel', propertySlug: 'main' }).content.accommodationCatalog, undefined);
  assert.equal(isDamoonWebsiteScope({ organizationSlug: 'damoon-hotel', propertySlug: 'other' }), false);
  assert.equal(isDamoonWebsiteScope({ organizationSlug: 'another-hotel', propertySlug: 'damoon' }), false);
  assert.deepEqual(withSiteDefaults({ ...blankDraft().content, title: { fa: 'Old revision' } }, site).accommodationCatalog, catalog);
});
test('Damoon editorial edits preserve read-only verified counts and require complete localized titles', () => {
  const site = { organizationSlug: 'damoon', propertySlug: 'damoon' };
  const draft = blankDraft(site);
  draft.content.title = { fa: 'نام' }; draft.content.hero.heading = { fa: 'عنوان' }; draft.content.introduction.body = { fa: 'متن' };
  assert.equal(checkDraftMinimum(draft, site), null);
  draft.content.accommodationCatalog.categories[0].title = { fa: 'اتاق' };
  assert.match(checkDraftMinimum(draft, site), /فارسی، انگلیسی و عربی/);
  draft.content.accommodationCatalog.categories[0].title = { fa: 'اتاق', en: 'Single room', ar: 'غرفة مفردة' };
  draft.content.accommodationCatalog.categories[0].count = 4;
  assert.match(checkDraftMinimum(draft, site), /فقط‌خواندنی/);
  draft.content.accommodationCatalog.categories[0].count = 3;
  assert.equal(checkDraftMinimum(draft, site), null);
  assert.equal(damoonSelectedAccommodationCatalog().categories.length, 8);
  const migrated = withSiteDefaults({ ...draft.content, accommodationCatalog: { ...draft.content.accommodationCatalog, categories: draft.content.accommodationCatalog.categories.filter(({ slug }) => !['twin', 'triple_suite', 'quad_suite', 'quint_suite', 'royal', 'vip'].includes(slug)).concat([
    { ...damoonSelectedAccommodationCatalog().categories[3], slug: 'suite-3-person', count: 6 },
    { ...damoonSelectedAccommodationCatalog().categories[4], slug: 'suite-4-person', count: 3 },
    { ...damoonSelectedAccommodationCatalog().categories[5], slug: 'suite-5-person', count: 2 },
  ]) } }, site);
  assert.deepEqual(migrated.accommodationCatalog.categories.map(({ slug }) => slug), ['single','double','twin','triple_suite','quad_suite','quint_suite','royal','vip']);
  assert.equal(migrated.accommodationCatalog.categories.find(({ slug }) => slug === 'triple_suite').count, 6);
});
test('required fields allow only a draft with explicit supplied text', () => {
  const draft = blankDraft();
  draft.content.title = {fa:'صفحه هتل'};
  draft.content.hero.heading = {fa:'عنوان'};
  draft.content.introduction.body = {fa:'معرفی واقعی'};
  assert.equal(checkDraftMinimum(draft), null);
});
test('editing one locale preserves all other translations and handles missing values', () => {
  const original = { fa: 'نام', en: 'Name' };
  const next = setLocalized(original, 'ar', 'اسم');
  assert.deepEqual(next, { fa: 'نام', en: 'Name', ar: 'اسم' });
  assert.deepEqual(original, {fa:'نام',en:'Name'});
  assert.equal(localized(next,'ar'),'اسم');
  assert.equal(localized(next,'fa'),'نام');
  assert.deepEqual(setLocalized(next, 'ar', ''), original);
});
test('new text section has a distinct key and ordering while preserving previous sections', () => {
  const content = blankDraft().content;
  const first = addTextSection(content);
  const second = addTextSection(first);
  assert.equal(first.sections.length, 1);
  assert.deepEqual(second.sections.map((s) => s.key), ['section-1','section-2']);
  assert.deepEqual(second.sections.map((s) => s.order), [0,1]);
  assert.deepEqual(content.sections, []);
});
test('sections can be reordered without changing content or visibility and new sections append', async () => {
  const { addSection, moveSection } = await import('../../../lib/hotel-cms/hotel-cms-editor.ts');
  let content = addSection(blankDraft().content, 'TEXT');
  content = addSection(content, 'FAQ');
  content.sections[0].body = { fa: 'approved text' };
  content.sections[1].visible = false;
  const moved = moveSection(content, 'section-2', -1);
  assert.deepEqual(moved.sections.slice().sort((a,b)=>a.order-b.order).map((section) => section.key), ['section-2', 'section-1']);
  assert.deepEqual(moved.sections.find((section) => section.key === 'section-1').body, { fa: 'approved text' });
  assert.equal(moved.sections.find((section) => section.key === 'section-2').visible, false);
  const appended = addSection(moved, 'TEXT');
  assert.equal(appended.sections.find((section) => section.key === 'section-3').order, 2);
  assert.equal(moveSection(content, 'section-1', -1), content);
});
test('cross-room and source-category image scopes, duplicates, and missing image id reject local draft', () => {
  const draft = blankDraft({ organizationSlug: 'damoon', propertySlug: 'damoon' });
  draft.content.title={fa:'نام'};draft.content.hero.heading={fa:'عنوان'};draft.content.introduction.body={fa:'معرفی'};
  draft.media=[{imageId:'image1',scope:'PROPERTY',roomTypeId:'room1',slot:'GALLERY',sortOrder:0,altText:{fa:'اتاق'}}];
  assert.match(checkDraftMinimum(draft), /نباید شناسه دسته اقامت/);
  draft.media[0].roomTypeId=null;
  draft.media.push({...draft.media[0],imageId:'image2'});
  assert.match(checkDraftMinimum(draft), /ترتیب تصاویر/);
  draft.media[1].sortOrder=1;draft.media[1].imageId='';
  assert.match(checkDraftMinimum(draft), /نمی‌تواند خالی/);
  draft.media = [{ imageId: 'image3', scope: 'ROOM_CATEGORY', roomTypeId: null, categorySlug: 'unknown', slot: 'GALLERY', sortOrder: 0, altText: { fa: 'تصویر' } }];
  assert.match(checkDraftMinimum(draft, { organizationSlug: 'damoon', propertySlug: 'damoon' }), /همین نسخه/);
  draft.media[0].categorySlug = 'single';
  assert.equal(checkDraftMinimum(draft, { organizationSlug: 'damoon', propertySlug: 'damoon' }), null);
});
test('new text section requires content before saving a new version', () => {
  const draft = blankDraft();
  draft.content.title = {fa:'نام'};
  draft.content.hero.heading = {fa:'عنوان'};
  draft.content.introduction.body = {fa:'متن'};
  draft.content = addTextSection(draft.content);
  assert.match(checkDraftMinimum(draft), /بخش‌های اضافه‌شده/);
  draft.content.sections[0].body = {fa:'متن واقعی'};
  assert.equal(checkDraftMinimum(draft), null);
});

test('typed section factories support features and FAQ without changing prior content', async () => {
  const {addSection,addFeatureItem,addFaqItem}=await import('../../../lib/hotel-cms/hotel-cms-editor.ts');
  const base=blankDraft().content;
  const features=addSection(base, 'FEATURE_LIST');
  assert.equal(features.sections[0].kind,'FEATURE_LIST');
  const faq=addSection(features,'FAQ');
  assert.deepEqual(faq.sections.map(s=>s.key),['section-1','section-2']);
  const nextFeature=addFeatureItem(faq.sections[0]);
  assert.equal(nextFeature.items[0].key,'feature-1');
  const nextFaq=addFaqItem(faq.sections[1]);
  assert.equal(nextFaq.items.length,1);
  assert.deepEqual(base.sections,[]);
});
test('feature lists require heading and item labels', async () => {
  const {addSection,addFeatureItem}=await import('../../../lib/hotel-cms/hotel-cms-editor.ts');
  const draft=blankDraft();
  draft.content.title={fa:'نام'};draft.content.hero.heading={fa:'عنوان'};draft.content.introduction.body={fa:'معرفی'};
  draft.content=addSection(draft.content,'FEATURE_LIST');
  assert.match(checkDraftMinimum(draft),/عنوان بخش امکانات/);
  draft.content.sections[0].heading={fa:'امکانات'};
  draft.content.sections[0]=addFeatureItem(draft.content.sections[0]);
  assert.match(checkDraftMinimum(draft),/عنوان هر مورد/);
  draft.content.sections[0].items[0].label={fa:'پارکینگ'};
  assert.equal(checkDraftMinimum(draft),null);
});
test('FAQ requires both a question and answer but preserves translations', async () => {
  const {addSection,addFaqItem}=await import('../../../lib/hotel-cms/hotel-cms-editor.ts');
  const draft=blankDraft();
  draft.content.title={fa:'نام'};draft.content.hero.heading={fa:'عنوان'};draft.content.introduction.body={fa:'معرفی'};
  draft.content=addSection(draft.content,'FAQ');
  draft.content.sections[0]=addFaqItem(draft.content.sections[0]);
  assert.match(checkDraftMinimum(draft),/پرسش و پاسخ/);
  draft.content.sections[0].items[0].question={fa:'ساعت پذیرش؟',en:'Check-in time?'};
  draft.content.sections[0].items[0].answer={fa:'اطلاعات تأییدشده'};
  assert.equal(checkDraftMinimum(draft),null);
  assert.equal(draft.content.sections[0].items[0].question.en,'Check-in time?');
});


test("legacy Persian VIP label becomes the owner-approved special suite label", () => {
  const site = { organizationSlug: "damoon-hotel", propertySlug: "damoon" };
  const content = blankDraft(site).content;
  content.accommodationCatalog.categories.find((category) => category.slug === "vip").title.fa = "سوئیت یک‌خوابه VIP";
  assert.equal(withSiteDefaults(content, site).accommodationCatalog.categories.find((category) => category.slug === "vip").title.fa, "سوئیت یک‌خوابه ویژه");
});
