# Self-hosted fonts

Montserrat, Open Sans and Science Gothic, from Google Fonts (SIL Open Font License 1.1). The
`@font-face` rules are at the top of `styles.css`.

- `*-latin.woff2`, `*-latin-ext.woff2`: the variable-weight files Google Fonts serves for those
  subsets, unchanged.
- `*-rupee.woff2`: only the rupee sign (U+20B9), cut from the latin-ext file so pages with
  prices don't download the whole latin-ext file for one character. Open Sans has no rupee sign.

To rebuild a rupee file (needs `pip install fonttools brotli`):

    pyftsubset fonts/montserrat-latin-ext.woff2 --unicodes=U+20B9 --layout-features='*' \
      --flavor=woff2 --output-file=fonts/montserrat-rupee.woff2
