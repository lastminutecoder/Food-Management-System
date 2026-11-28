import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EVENT_LOGO,
  DEFAULT_EVENT_NAME,
  DEFAULT_EVENT_SUBTITLE,
  getEffectiveEventLogo,
  getEffectiveEventName,
  getEffectiveEventSubtitle,
  MAX_EVENT_LOGO_LENGTH,
  sanitizeEventSlug,
  validateEventLogoUrl,
} from './eventBranding';

test('eventBranding returns sensible defaults when settings fields are blank or missing', () => {
  assert.equal(getEffectiveEventName(null), DEFAULT_EVENT_NAME);
  assert.equal(getEffectiveEventName({ eventName: '   ' }), DEFAULT_EVENT_NAME);
  assert.equal(getEffectiveEventName({ eventName: 'DIU Tech Fest 2027' }), 'DIU Tech Fest 2027');

  assert.equal(getEffectiveEventSubtitle(undefined), DEFAULT_EVENT_SUBTITLE);
  assert.equal(
    getEffectiveEventSubtitle({ eventSubtitle: 'Annual Hackathon Logistics' }),
    'Annual Hackathon Logistics'
  );

  assert.equal(getEffectiveEventLogo({}), DEFAULT_EVENT_LOGO);
  assert.equal(
    getEffectiveEventLogo({ eventLogoUrl: 'https://example.com/logo.png' }),
    'https://example.com/logo.png'
  );
});

test('sanitizeEventSlug creates clean lowercase export filenames for any event name', () => {
  assert.equal(sanitizeEventSlug('BAUST National CSE Fest 2027'), 'baust_national_cse_fest_2027');
  assert.equal(sanitizeEventSlug('IEEE Summit @ Dhaka!!'), 'ieee_summit_dhaka');
  assert.equal(sanitizeEventSlug(''), 'baust_national_cse_fest_2027');
});

test('validateEventLogoUrl permits valid paths/URLs/data URIs and blocks invalid or oversized logos', () => {
  assert.equal(validateEventLogoUrl('').valid, true);
  assert.equal(validateEventLogoUrl('/assets/aistudio/image_44787da1.png').valid, true);
  assert.equal(validateEventLogoUrl('https://cdn.example.org/logo.png').valid, true);
  assert.equal(
    validateEventLogoUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB').valid,
    true
  );

  assert.equal(validateEventLogoUrl('javascript:alert(1)').valid, false);
  assert.equal(validateEventLogoUrl('ftp://invalid.example.com/logo.png').valid, false);
  assert.equal(
    validateEventLogoUrl(`data:image/png;base64,${'A'.repeat(MAX_EVENT_LOGO_LENGTH)}`).valid,
    false
  );
});
