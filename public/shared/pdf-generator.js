(function () {
    const PDFMAKE_VERSION = '0.3.16';
    const AUTHOR = 'Public Health Center 28 Krung Thon Buri';
    const THAI_FONT = 'Sarabun';
    const EN_FONT = 'Sarabun';
    const LOGO_URL = '/media/logo/028-logo.png';
    const MM = 72 / 25.4;
    const MODULE_META = Symbol.for('clinicalPdfModule');
    // Mirrors layout-policy.mjs SHORT_MODULE_MAX_PAGE_FRACTION.
    const SHORT_MODULE_MAX_PAGE_FRACTION = 0.35;
    const PAGE_HEIGHT = 297 * MM;
    const PAGE_MARGIN_TOP = mm(34);
    // Mirrors the header top margin; measured header-to-body clearance is ~19.9 pt.
    const BODY_FOOTER_CLEARANCE = mm(7);
    const PAGE_MARGIN_BOTTOM = mm(30) + BODY_FOOTER_CLEARANCE;
    const PAGE_BODY_HEIGHT = PAGE_HEIGHT - PAGE_MARGIN_TOP - PAGE_MARGIN_BOTTOM;

    const logoDataUrlPromises = new Map();
    let fontsReadyPromise = null;

    function mm(value) {
        return value * MM;
    }

    function pad2(value) {
        return String(value).padStart(2, '0');
    }

    const MONTHS_EN = Object.freeze([
        'Jan', 'Feb', 'Mar', 'Apr',
        'May', 'Jun', 'Jul', 'Aug',
        'Sep', 'Oct', 'Nov', 'Dec'
    ]);
    const MONTHS_TH = Object.freeze([
        'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.',
        'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.',
        'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
    ]);

    function formatPrintedDate(date) {
        const day = pad2(date.getDate()), month = date.getMonth(), year = date.getFullYear();
        return `${day} ${MONTHS_TH[month]} ${year + 543} (${day} ${MONTHS_EN[month]} ${year})`;
    }

    function formatIsoDateTime(date) {
        return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}T${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
    }

    function sanitizeFilenamePart(value, fallback) {
        const sanitized = String(value || '')
            .trim()
            .replace(/[\\/:*?"<>|]+/g, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-');
        return sanitized || fallback;
    }

    function toAbsoluteUrl(path) {
        return new URL(path, window.location.origin).href;
    }

    function isThaiText(value) {
        return /[\u0E00-\u0E7F]/.test(value);
    }

    function inlineOptions(options) {
        const keys = ['fontSize', 'bold', 'italics', 'decoration', 'decorationStyle', 'decorationColor', 'color', 'background'];
        return keys.reduce((acc, key) => {
            if (Object.prototype.hasOwnProperty.call(options, key)) acc[key] = options[key];
            return acc;
        }, {});
    }

    function splitTextRuns(value, options = {}) {
        const raw = String(value || '');
        if (!raw) return [{ text: '', font: THAI_FONT }];
        const inline = inlineOptions(options);
        return raw.match(/[\u0E00-\u0E7F]+|[^\u0E00-\u0E7F]+/g).map(part => Object.assign({
            text: part,
            font: isThaiText(part) ? THAI_FONT : EN_FONT
        }, inline));
    }

    function normalizeTextParts(parts) {
        if (Array.isArray(parts)) return parts.flatMap(normalizeTextParts);
        if (typeof parts === 'string' || typeof parts === 'number') return splitTextRuns(parts);
        if (parts && typeof parts === 'object' && typeof parts.text === 'string') {
            return [Object.assign({}, parts, { text: splitTextRuns(parts.text, parts) })];
        }
        return [parts];
    }

    function registerFonts() {
        if (fontsReadyPromise) return fontsReadyPromise;
        if (!window.pdfMake || typeof window.pdfMake.addFonts !== 'function') {
            throw new Error('pdfmake is not loaded.');
        }
        if (typeof window.pdfMake.setUrlAccessPolicy === 'function') {
            window.pdfMake.setUrlAccessPolicy((url) => new URL(url).origin === window.location.origin);
        }
        const fonts = {
            Sarabun: {
                normal: toAbsoluteUrl('/vendor/fonts/Sarabun-Regular.ttf'),
                bold: toAbsoluteUrl('/vendor/fonts/Sarabun-Bold.ttf'),
                italics: toAbsoluteUrl('/vendor/fonts/Sarabun-Italic.ttf'),
                bolditalics: toAbsoluteUrl('/vendor/fonts/Sarabun-BoldItalic.ttf')
            }
        };
        window.pdfMake.addFonts(fonts);
        const urls = [...new Set(Object.values(fonts).flatMap(font => Object.values(font)))];
        fontsReadyPromise = Promise.all(urls.map(async url => {
            const response = await fetch(url, { cache: 'force-cache' });
            if (!response.ok) throw new Error(`Failed to load PDF font ${url}: ${response.status}`);
            await response.arrayBuffer();
        })).catch(error => {
            fontsReadyPromise = null;
            throw error;
        });
        return fontsReadyPromise;
    }

    function blobToDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    async function fetchDataUrl(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Failed to load ${url}: ${response.status}`);
        return blobToDataUrl(await response.blob());
    }

    function getLogoDataUrl(url = LOGO_URL) {
        if (!logoDataUrlPromises.has(url)) {
            logoDataUrlPromises.set(url, fetchDataUrl(url).catch(error => {
                logoDataUrlPromises.delete(url);
                throw error;
            }));
        }
        return logoDataUrlPromises.get(url);
    }

    function text(value, options = {}) {
        return Object.assign({ text: splitTextRuns(value, options) }, options);
    }

    function bold(value, options = {}) {
        return text(value, Object.assign({ bold: true }, options));
    }

    function highlight(value, options = {}) {
        return text(String(value || '').trim(), Object.assign({
            bold: true,
            decoration: 'underline',
            decorationStyle: 'dotted'
        }, options));
    }

    function line(parts, options = {}) {
        return Object.assign({ text: normalizeTextParts(parts), margin: [0, 0, 0, 0.75] }, options);
    }

    function para(parts, options = {}) {
        if (Array.isArray(parts)) return line(parts, options);
        if (parts && typeof parts === 'object') return line([parts], options);
        return line([String(parts || '')], options);
    }

    function title(value, fontSize = 15) {
        return {
            text: splitTextRuns(value, { bold: true }),
            alignment: 'center',
            bold: true,
            fontSize,
            margin: [0, 0, 0, 1.5]
        };
    }

    function sectionTitle(value) {
        return {
            text: splitTextRuns(value, { bold: true }),
            bold: true,
            fontSize: 9,
            margin: [0, 4, 0, 1]
        };
    }

    function convertBEtoCE(beDate) {
        if (!beDate || typeof beDate !== 'string') return '';
        const match = beDate.match(/^(\d{2}\/(?:\d{2}\/)?)(\d{4})$/);
        if (!match) return '';
        const year = parseInt(match[2], 10);
        return Number.isNaN(year) ? '' : `${match[1]}${year - 543}`;
    }

    function convertCEtoBE(ceDate) {
        if (!ceDate || typeof ceDate !== 'string') return '';
        const match = ceDate.match(/^(\d{2}\/(?:\d{2}\/)?)(\d{4})$/);
        if (!match) return '';
        const year = parseInt(match[2], 10);
        return Number.isNaN(year) ? '' : `${match[1]}${year + 543}`;
    }

    function convertPartialBEtoCE(value) {
        return convertBEtoCE(value);
    }

    function highlightedDatePair(beDate) {
        const ceDate = convertBEtoCE(beDate);
        return ceDate ? [highlight(beDate), ' (', highlight(ceDate), ')'] : [highlight(beDate)];
    }

    function partialDatePair(beDate) {
        const ceDate = convertPartialBEtoCE(beDate);
        return ceDate ? [highlight(beDate), ' (', highlight(ceDate), ')'] : [highlight(beDate)];
    }

    function listItem(parts, nested = []) {
        if (!nested.length) {
            if (Array.isArray(parts)) return { text: normalizeTextParts(parts) };
            if (typeof parts === 'string' || typeof parts === 'number') return { text: normalizeTextParts(parts) };
            if (parts && typeof parts === 'object') return parts;
            return { text: normalizeTextParts(String(parts || '')) };
        }
        return {
            stack: [
                Array.isArray(parts) ? { text: normalizeTextParts(parts) } : (parts && typeof parts === 'object' ? parts : { text: normalizeTextParts(String(parts || '')) }),
                { ul: nested, margin: [8, 0, 0, 0] }
            ]
        };
    }

    function makeHeader(logoDataUrl) {
        return function () {
            return {
                margin: [mm(13), mm(7), mm(13), 0],
                table: {
                    widths: [223, '*'],
                    body: [[
                        { image: logoDataUrl, height: 223 * 1182 / 5300, margin: [0, 2, 4, 2] },
                        {
                            text: [
                                ...splitTextRuns('ศูนย์บริการสาธารณสุข 28 กรุงธนบุรี\nPublic Health Center 28 Krung Thon Buri\n', { bold: true, fontSize: 9 }),
                                ...splitTextRuns('สำนักอนามัย / Health Department\nกรุงเทพมหานคร / Bangkok Metropolitan Administration', { fontSize: 6.5 })
                            ],
                            alignment: 'right',
                            fontSize: 6.5,
                            lineHeight: 0.95,
                            margin: [0, 7, 0, 2]
                        }
                    ]]
                },
                layout: {
                    hLineWidth: (i, node) => i === node.table.body.length ? 0.5 : 0,
                    vLineWidth: () => 0,
                    hLineColor: () => '#777',
                    paddingLeft: () => 0,
                    paddingRight: () => 0,
                    paddingTop: () => 0,
                    paddingBottom: () => 3
                }
            };
        };
    }

    function makeFooter(printedDate, logoDataUrl) {
        // Five Sarabun lines at the existing spacing, including the stamp margins.
        const textHeight = 6.5 * 1.3 * 0.85 * 5 + 2;
        return function (currentPage, pageCount) {
            return {
                margin: [mm(13), BODY_FOOTER_CLEARANCE, mm(13), mm(7)],
                table: {
                    widths: ['*', 180],
                    body: [[{
                        stack: [
                            bold(`เอกสารฉบับนี้จะสมบูรณ์เมื่อมีตราประทับเท่านั้น / Valid only with an official stamp.\nพิมพ์เมื่อ / Printed on: ${printedDate} · หน้า / Page: ${currentPage} of ${pageCount}`, { margin: [0, 1, 0, 1] }),
                            text('ศูนย์บริการสาธารณสุข 28 กรุงธนบุรี 124/16 ถนนกรุงธนบุรี แขวงบางลำภูล่าง เขตคลองสาน กรุงเทพฯ 10600', { margin: [0, 0, 0, 0] }),
                            text('Public Health Center 28 Krung Thon Buri 124/16 Krung Thon Buri Road, Khlong San, Bangkok 10600, Thailand', { margin: [0, 0, 0, 0] }),
                            text('โทร / Tel: +66 (0) 96 797 1610, +66 (0) 96 323 1696 - อีเมล / Email: 028tbclinic@gmail.com', { margin: [0, 0, 0, 0] })
                        ],
                        margin: [0, 0, 8, 0],
                        fontSize: 6.5,
                        lineHeight: 0.85
                    }, { image: logoDataUrl, height: textHeight, alignment: 'right' }]]
                },
                layout: {
                    hLineWidth: i => i === 0 ? 0.5 : 0,
                    vLineWidth: () => 0,
                    hLineColor: () => '#777',
                    paddingLeft: () => 0,
                    paddingRight: () => 0,
                    paddingTop: () => 1,
                    paddingBottom: () => 0
                }
            };
        };
    }

    function buildDocDefinition({ type, content, logoDataUrl, footerLogoDataUrl, generatedAt, language, pageBreakBefore = clinicalPageBreakBefore }) {
        return {
            pageSize: 'A4',
            pageMargins: [mm(15), PAGE_MARGIN_TOP, mm(15), PAGE_MARGIN_BOTTOM],
            header: makeHeader(logoDataUrl),
            footer: makeFooter(formatPrintedDate(generatedAt), footerLogoDataUrl),
            info: {
                title: type,
                author: AUTHOR,
                subject: `${type} generated by ${AUTHOR}`,
                creator: AUTHOR,
                producer: `${AUTHOR} using pdfmake ${PDFMAKE_VERSION}`,
                creationDate: generatedAt,
                modDate: generatedAt
            },
            defaultStyle: {
                font: THAI_FONT,
                fontSize: 10,
                lineHeight: 1.05
            },
            styles: {
                english: { font: EN_FONT },
                small: { fontSize: 7.5 }
            },
            content,
            pageBreakBefore
        };
    }

    function clinicalPageBreakBefore(currentNode, helpers) {
        const id = currentNode && currentNode.id;
        if (typeof id !== 'string' || !id.startsWith('ch-')) return false;
        const detailId = 'cd-' + id.slice(3);
        const nextPage = helpers && typeof helpers.getNodesOnNextPage === 'function' ? helpers.getNodesOnNextPage() : [];
        return nextPage.some(node => node && node.id === detailId);
    }

    function moduleGroups(content) {
        const groups = [];
        let current = null;
        for (let index = 0; index < content.length; index++) {
            const node = content[index];
            const meta = node && typeof node === 'object' ? node[MODULE_META] : null;
            if (!meta || meta.containsManualPageBreak) {
                current = null;
                continue;
            }
            if (!current || current.moduleKey !== meta.moduleKey) {
                current = { moduleKey: meta.moduleKey, moduleId: meta.moduleId, start: index, end: index + 1 };
                groups.push(current);
            }
            current.end = index + 1;
        }
        return groups;
    }

    function cloneContent(value) {
        if (Array.isArray(value)) return value.map(cloneContent);
        if (value && typeof value === 'object') {
            const copy = {};
            for (const [key, item] of Object.entries(value)) copy[key] = cloneContent(item);
            return copy;
        }
        return value;
    }

    function moduleStackId(group) {
        return 'pm-' + group.moduleKey;
    }

    function firstPassContent(content, groups) {
        const cloned = cloneContent(content);
        const starts = new Map(groups.map(group => [group.start, group]));
        const topLevel = [];
        const result = [];
        let index = 0;
        while (index < cloned.length) {
            const group = starts.get(index);
            if (group) {
                const id = moduleStackId(group);
                result.push({ stack: cloned.slice(group.start, group.end), id });
                topLevel.push({ id });
                index = group.end;
                continue;
            }
            const id = 'p1-' + index;
            const node = cloned[index];
            if (node && typeof node === 'object') node.id = id;
            result.push(node);
            topLevel.push({ id });
            index++;
        }
        return { content: result, topLevel };
    }

    function measureEligibleModules(content, groups, topLevel, observed) {
        const eligible = new Set();
        const bodyBottom = PAGE_HEIGHT - PAGE_MARGIN_BOTTOM;
        const nextObservedAfter = id => {
            const start = topLevel.findIndex(entry => entry.id === id);
            for (let index = start + 1; index < topLevel.length; index++) {
                const node = observed.get(topLevel[index].id);
                if (node && node.startPosition) return node;
            }
            return null;
        };
        for (const group of groups) {
            const id = moduleStackId(group);
            const node = observed.get(id);
            if (!node || !node.startPosition || typeof node.startPosition.top !== 'number') continue;
            const pages = Array.from(new Set(node.pageNumbers || [])).sort((a, b) => a - b);
            if (!pages.length || pages.length > 2) continue;
            const startTop = node.startPosition.top;
            const first = content[group.start];
            const margin = first && first.margin;
            const topMargin = typeof margin === 'number' ? margin : Array.isArray(margin) && typeof margin[1] === 'number' ? Math.max(0, margin[1]) : 0;
            let heightUpper;
            if (pages.length === 1) {
                const next = nextObservedAfter(id);
                const bottom = next && next.startPosition.pageNumber === pages[0] ? Math.min(bodyBottom, next.startPosition.top) : bodyBottom;
                heightUpper = bottom - startTop + topMargin;
            } else {
                const firstUpper = bodyBottom - startTop + topMargin;
                const next = nextObservedAfter(id);
                const lastPage = pages[pages.length - 1];
                const lastUpper = next && next.startPosition.pageNumber === lastPage ? next.startPosition.top - PAGE_MARGIN_TOP : PAGE_BODY_HEIGHT;
                heightUpper = firstUpper + Math.max(0, lastUpper);
            }
            if (heightUpper > 0 && heightUpper <= PAGE_BODY_HEIGHT * SHORT_MODULE_MAX_PAGE_FRACTION) {
                eligible.add(group.moduleKey);
            }
        }
        return eligible;
    }

    function groupedContent(content, groups, eligible) {
        if (!eligible.size) return content;
        const starts = new Map(groups.filter(group => eligible.has(group.moduleKey)).map(group => [group.start, group]));
        const result = [];
        for (let index = 0; index < content.length;) {
            const group = starts.get(index);
            if (!group) {
                result.push(content[index]);
                index++;
                continue;
            }
            result.push({ stack: content.slice(group.start, group.end), unbreakable: true });
            index = group.end;
        }
        return result;
    }

    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

function buildFilename(type, patientName, generatedAt) {
    return `${formatIsoDateTime(generatedAt)}-${sanitizeFilenamePart(type, 'Document')}-${sanitizeFilenamePart(patientName, 'Patient')}.pdf`;
  }

  async function buildPdf({ type, patientName, content, generatedAt, language }) {
    await registerFonts();
    const [logoDataUrl, footerLogoDataUrl] = await Promise.all([getLogoDataUrl(), getLogoDataUrl('/media/logo/logo.png')]);
    const base = { type, logoDataUrl, footerLogoDataUrl, generatedAt, language };
    const groups = Array.isArray(content) ? moduleGroups(content) : [];
    let finalContent = content;
    if (groups.length) {
        const { content: pass1Content, topLevel } = firstPassContent(content, groups);
        const observed = new Map();
        const topLevelIds = new Set(topLevel.map(entry => entry.id));
        const pass1Definition = buildDocDefinition({
            ...base,
            content: pass1Content,
            pageBreakBefore: (node, helpers) => {
                if (node && topLevelIds.has(node.id)) observed.set(node.id, node);
                return clinicalPageBreakBefore(node, helpers);
            }
        });
        await window.pdfMake.createPdf(pass1Definition).getBuffer();
        const eligible = measureEligibleModules(content, groups, topLevel, observed);
        finalContent = groupedContent(content, groups, eligible);
    }
    const docDefinition = buildDocDefinition({ ...base, content: finalContent });
    return window.pdfMake.createPdf(docDefinition);
  }

  async function generateDataUrl({ type, patientName, content, language }) {
    const pdf = await buildPdf({ type, patientName, content, language, generatedAt: new Date() });
    return pdf.getDataUrl();
  }

  async function generateBlob(payload) {
    const pdf = await buildPdf(Object.assign({}, payload, { generatedAt: new Date() }));
    return pdf.getBlob();
  }

  async function save({ type, patientName, content, language }) {
    const generatedAt = new Date();
    const pdf = await buildPdf({ type, patientName, content, language, generatedAt });
    const blob = await pdf.getBlob();
    downloadBlob(blob, buildFilename(type, patientName, generatedAt));
  }

  async function print({ type, patientName, content, language }) {
    const pdf = await buildPdf({ type, patientName, content, language, generatedAt: new Date() });
    await pdf.print();
  }

  async function generateAndPrint({ type, patientName, content, language }) {
    const generatedAt = new Date();
    const pdf = await buildPdf({ type, patientName, content, language, generatedAt });
    const blob = await pdf.getBlob();
    downloadBlob(blob, buildFilename(type, patientName, generatedAt));
    setTimeout(async () => {
      try {
        await pdf.print();
      } catch (error) {
        console.warn('Unable to trigger PDF print dialog:', error);
      }
    }, 250);
  }

  window.PdfGenerator = {
    generateAndPrint,
    save,
    print,
    generateDataUrl,
    generateBlob,
        helpers: {
            bold,
            convertBEtoCE,
            convertCEtoBE,
            convertPartialBEtoCE,
            highlight,
            highlightedDatePair,
            line,
            listItem,
            para,
            partialDatePair,
            sectionTitle,
            text,
            title
        }
    };
})();
