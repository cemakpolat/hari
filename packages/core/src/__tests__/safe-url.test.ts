import { describe, expect, it } from 'vitest';
import { safeUrl } from '../validation/safe-url';

describe('safeUrl', () => {
  it('keeps web, mail and relative addresses', () => {
    for (const url of ['https://a.test/x?y=1', 'http://localhost:3000', 'mailto:a@b.test', '/docs/a.pdf', 'a.pdf', '#section']) {
      expect(safeUrl(url)).toBe(url);
    }
  });

  it('drops addresses that can run script or read local files, however they are disguised', () => {
    for (const url of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' \u0001javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', 'file:///etc/passwd', 'https://[', '', undefined]) {
      expect(safeUrl(url)).toBeUndefined();
    }
  });
});
