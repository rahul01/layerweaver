(function captureAttribution() {
  // Mirrors nextAttribution() in shop/cart-utils.js (unit-tested there).
  // An ad click (any utm_* or an fbclid) always replaces what's stored - the
  // latest click wins. Otherwise an external referrer only counts when
  // nothing is stored or it's over 30 days old; on-site browsing never does.
  const KEY = 'lw_attribution';
  const TTL_DAYS = 30;
  try {
    const existing = JSON.parse(localStorage.getItem(KEY) || 'null');
    const now = Date.now();
    const params = new URLSearchParams(location.search);
    const utm = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach(k => {
      const v = params.get(k);
      if (v) utm[k] = v;
    });
    const fbclid = params.get('fbclid') || '';
    const isClick = Object.keys(utm).length > 0 || !!fbclid;

    const ref = document.referrer || '';
    let refHost = '';
    try { refHost = ref ? new URL(ref).hostname.replace(/^www\./, '') : ''; } catch {}
    const isOwnDomain = !!refHost && refHost === location.hostname.replace(/^www\./, '');
    const fresh = existing && (now - existing.capturedAt) < TTL_DAYS * 86400000;

    if (!isClick) {
      if (fresh) return;
      if ((!ref || isOwnDomain) && existing) return;
    }

    localStorage.setItem(KEY, JSON.stringify({
      source: utm.utm_source || (fbclid ? 'facebook' : (isOwnDomain ? '' : (refHost || 'direct'))),
      ...utm,
      ...(fbclid ? { fbclid } : {}),
      referrer: (!isOwnDomain && ref) ? ref : '',
      landingPage: location.pathname,
      capturedAt: now,
    }));
  } catch (e) { /* localStorage unavailable - best effort only */ }
})();

(function passUtmToWhatsApp() {
  // Mirrors withUtmTags() in shop/cart-utils.js (unit-tested there). A
  // WhatsApp chat carries only its text, so when someone taps a WhatsApp
  // link the original utm_* tags they arrived with go on our site link in
  // the typed message (the current page's link if it has none). The
  // dashboard reads them back from the chat. At tap time, so links built
  // later (product variants, the order-by box) get them too.
  const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  document.addEventListener('click', function (e) {
    const link = e.target.closest && e.target.closest('a[href]');
    if (!link) return;
    let url;
    try { url = new URL(link.href); } catch (err) { return; }
    if (!/(^|\.)wa\.me$/.test(url.hostname) && url.hostname !== 'api.whatsapp.com') return;
    let attr = null;
    try { attr = JSON.parse(localStorage.getItem('lw_attribution') || 'null'); } catch (err) {}
    const tags = KEYS.filter(function (k) { return attr && attr[k]; });
    if (!tags.length) return;
    const text = url.searchParams.get('text') || '';
    if (/utm_[a-z]+=/i.test(text)) return;
    const tag = function (l) { const u = new URL(l); tags.forEach(function (k) { u.searchParams.set(k, attr[k]); }); return u.toString().replace(/\+/g, '%20'); };
    const ours = /https?:\/\/(?:www\.)?layerweaver\.com\/[^\s]*/i;
    const page = location.origin + location.pathname;
    url.searchParams.set('text', ours.test(text) ? text.replace(ours, tag) : (text.trim() || 'Hi!') + '\n' + tag(page));
    link.href = url.toString();
  }, true);
})();

// Wait for the DOM to be fully loaded
document.addEventListener('DOMContentLoaded', function() {
    // Mobile navigation toggle
    const hamburger = document.querySelector('.hamburger');
    const navLinks = document.querySelector('.nav-links');
    
    if (hamburger) {
        hamburger.addEventListener('click', function() {
            hamburger.classList.toggle('active');
            navLinks.classList.toggle('active');
        });
    }
    
    // Close mobile menu when clicking a nav link
    const navItems = document.querySelectorAll('.nav-links a');
    navItems.forEach(item => {
        item.addEventListener('click', function() {
            if (hamburger.classList.contains('active')) {
                hamburger.classList.remove('active');
                navLinks.classList.remove('active');
            }
        });
    });
    
    // Testimonial slider functionality
    let currentSlide = 0;
    const slides = document.querySelectorAll('.testimonial-slide');
    const dots = document.querySelectorAll('.dot');
    
    // Only initialize if elements exist
    if (slides.length > 0 && dots.length > 0) {
        // Hide all slides except the first one
        for (let i = 1; i < slides.length; i++) {
            slides[i].style.display = 'none';
        }
        
        // Add click event to dots
        dots.forEach((dot, index) => {
            dot.addEventListener('click', function() {
                showSlide(index);
            });
        });
        
        // Create and append navigation arrows
        const testimonialSlider = document.querySelector('.testimonial-slider');
        if (testimonialSlider) {
            // Create previous arrow
            const prevArrow = document.createElement('button');
            prevArrow.type = 'button';
            prevArrow.setAttribute('aria-label', 'Previous review');
            prevArrow.className = 'testimonial-arrow testimonial-prev';
            prevArrow.innerHTML = '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>';
            testimonialSlider.appendChild(prevArrow);
            
            // Create next arrow
            const nextArrow = document.createElement('button');
            nextArrow.type = 'button';
            nextArrow.setAttribute('aria-label', 'Next review');
            nextArrow.className = 'testimonial-arrow testimonial-next';
            nextArrow.innerHTML = '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
            testimonialSlider.appendChild(nextArrow);
            
            // Add click events to arrows
            prevArrow.addEventListener('click', prevSlide);
            nextArrow.addEventListener('click', nextSlide);
            
            // Add keyboard navigation
            document.addEventListener('keydown', function(e) {
                if (e.key === 'ArrowLeft') {
                    prevSlide();
                } else if (e.key === 'ArrowRight') {
                    nextSlide();
                }
            });
        }
        
        function showSlide(index) {
            // Hide current slide
            slides[currentSlide].style.display = 'none';
            dots[currentSlide].classList.remove('active');
            
            // Show selected slide
            currentSlide = index;
            slides[currentSlide].style.display = 'block';
            dots[currentSlide].classList.add('active');
        }
        
        function nextSlide() {
            let nextIndex = currentSlide + 1;
            if (nextIndex >= slides.length) {
                nextIndex = 0;
            }
            showSlide(nextIndex);
        }
        
        function prevSlide() {
            let prevIndex = currentSlide - 1;
            if (prevIndex < 0) {
                prevIndex = slides.length - 1;
            }
            showSlide(prevIndex);
        }
    }

    // Testimonial photo lightbox - click a review photo to view it full-size
    const testimonialPhotos = document.querySelectorAll('.testimonial-photo');
    if (testimonialPhotos.length > 0) {
        const photoLightbox = document.createElement('div');
        photoLightbox.className = 'photo-lightbox';
        photoLightbox.innerHTML = `
            <div class="photo-lightbox-content">
                <span class="photo-lightbox-close">&times;</span>
                <img class="photo-lightbox-image" alt="">
            </div>
        `;
        document.body.appendChild(photoLightbox);
        const photoLightboxImage = photoLightbox.querySelector('.photo-lightbox-image');

        function openPhotoLightbox(img) {
            photoLightboxImage.src = img.dataset.full || img.src;
            photoLightboxImage.alt = img.alt;
            photoLightbox.style.display = 'flex';
            document.body.style.overflow = 'hidden';
        }

        function closePhotoLightbox() {
            photoLightbox.style.display = 'none';
            document.body.style.overflow = '';
        }

        testimonialPhotos.forEach(photo => {
            photo.addEventListener('click', () => {
                const img = photo.querySelector('img');
                if (img) openPhotoLightbox(img);
            });
        });

        photoLightbox.addEventListener('click', (e) => {
            if (e.target === photoLightbox) closePhotoLightbox();
        });
        photoLightbox.querySelector('.photo-lightbox-close').addEventListener('click', closePhotoLightbox);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closePhotoLightbox();
        });
    }

    // Smooth scrolling for anchor links (links with data-own-scroll do their own scrolling)
    document.querySelectorAll('a[href^="#"]:not([data-own-scroll])').forEach(anchor => {
        anchor.addEventListener('click', function(e) {
            e.preventDefault();
            
            const target = document.querySelector(this.getAttribute('href'));
            if (target) {
                window.scrollTo({
                    top: target.offsetTop - 80, // Offset for fixed header
                    behavior: 'smooth'
                });
            }
        });
    });
    
    // Contact form and newsletter code removed (no forms in current design)
    
    // Header scroll effect
    const header = document.querySelector('header');
    if (header) {
        const isShop = header.classList.contains('shop-header');
        const paddingTarget = isShop ? header.querySelector('.container') : header;
        const collectionTopbar = document.querySelector('.collection-topbar');
        const spacer = document.querySelector('.header-spacer');
        const announcementBar = document.querySelector('.announcement-bar');
        if (announcementBar) {
            header.style.top = announcementBar.offsetHeight + 'px';
        }
        function syncHeaderLayout() {
            if (announcementBar) header.style.top = announcementBar.offsetHeight + 'px';
            if (!spacer && !collectionTopbar) return;
            var h = header.offsetHeight + header.getBoundingClientRect().top;
            if (spacer) spacer.style.height = h + 'px';
            if (collectionTopbar) collectionTopbar.style.top = h + 'px';
        }
        window.addEventListener('scroll', function() {
            if (window.scrollY > 100) {
                if (!isShop) {
                    paddingTarget.style.paddingTop = '10px';
                    paddingTarget.style.paddingBottom = '10px';
                }
                header.style.boxShadow = '0 2px 20px rgba(0, 0, 0, 0.1)';
            } else {
                if (!isShop) {
                    paddingTarget.style.paddingTop = '15px';
                    paddingTarget.style.paddingBottom = '15px';
                }
                header.style.boxShadow = '0 2px 10px rgba(0, 0, 0, 0.1)';
            }
            syncHeaderLayout();
        });
        syncHeaderLayout();
        window.addEventListener('resize', syncHeaderLayout);
    }
    
    // Gallery items (simplified version without filtering)
    const galleryItems = document.querySelectorAll('.gallery-item');
    
    // Reveal animations on scroll
    const revealElements = document.querySelectorAll('.service-card, .gallery-item, .process-step');
    
    // Check if IntersectionObserver is supported
    if ('IntersectionObserver' in window && revealElements.length > 0) {
        const revealOptions = {
            threshold: 0.1,
            rootMargin: '0px 0px -50px 0px'
        };
        
        const revealObserver = new IntersectionObserver(function(entries, observer) {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.style.opacity = '1';
                    entry.target.style.transform = 'translateY(0)';
                    observer.unobserve(entry.target);
                }
            });
        }, revealOptions);
        
        revealElements.forEach(element => {
            // Set initial styles
            element.style.opacity = '0';
            element.style.transform = 'translateY(30px)';
            element.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
            
            revealObserver.observe(element);
        });
    } else {
        // Fallback for browsers that don't support IntersectionObserver
        revealElements.forEach(element => {
            element.style.opacity = '1';
            element.style.transform = 'translateY(0)';
        });
    }

    // Hero carousel
    const heroTrack = document.querySelector('.hero-carousel-track');
    const heroSlides = document.querySelectorAll('.hero-carousel-slide');
    const heroDots = document.querySelectorAll('.hero-dot');
    if (heroTrack && heroSlides.length > 0) {
        let current = 0;
        let timer;

        function goTo(n) {
            heroSlides[current].classList.remove('active');
            heroDots[current].classList.remove('active');
            current = (n + heroSlides.length) % heroSlides.length;
            heroSlides[current].classList.add('active');
            heroDots[current].classList.add('active');
            heroTrack.style.transform = `translateX(-${current * 100}%)`;
        }

        function startTimer() {
            clearInterval(timer);
            timer = setInterval(() => goTo(current + 1), 4000);
        }

        heroDots.forEach((dot, i) => dot.addEventListener('click', () => { goTo(i); startTimer(); }));

        const heroCarousel = document.querySelector('.hero-carousel');
        heroCarousel.addEventListener('mouseenter', () => clearInterval(timer));
        heroCarousel.addEventListener('mouseleave', startTimer);

        startTimer();
    }

    // Universal click tracking via event delegation
    function getClickSection(el) {
        const map = [
            ['.shop-trust-strip',   'trust_strip'],
            ['#cart-drawer',        'cart_drawer'],
            ['.product-actions',    'product_actions'],
            ['.product-hero',       'product_hero'],
            ['.faq-item',           'faq'],
            ['.contact-card',       'contact_card'],
            ['.contact',            'contact'],
            ['.course-card',        'course_card'],
            ['.workshop-hero',      'workshop_hero'],
            ['#testimonials',       'testimonials'],
            ['#about',              'about'],
            ['#hero',               'hero'],
            ['.hero',               'hero'],
            ['.footer-nav',         'footer'],
            ['footer',              'footer'],
            ['header',              'header'],
            ['main',                'main'],
        ];
        for (const [selector, name] of map) {
            if (el.closest(selector)) return name;
        }
        return 'page';
    }

    document.addEventListener('click', function(e) {
        if (typeof gtag !== 'function') return;
        const el = e.target.closest('a, button');
        if (!el) return;

        const href = el.href || '';
        const label = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80);
        const page = location.pathname;
        const section = getClickSection(el);

        let type = null;

        if (href.includes('wa.me'))                                                                type = 'whatsapp';
        else if (href.includes('instagram.com'))                                                   type = 'instagram';
        else if (el.closest('.shop-trust-strip'))                                                  type = 'trust_strip';
        else if (el.closest('.footer-nav'))                                                        type = 'footer_nav';
        else if (el.closest('.nav-links, .shop-nav'))                                              type = 'nav';
        else if (el.closest('.workshop-cta, .enroll-cta') || /enroll|register|book/i.test(label)) type = 'enroll';
        else if (el.classList.contains('btn-primary') || el.classList.contains('btn-secondary'))   type = 'cta';

        if (type) gtag('event', 'click', { type, label, page, section });

        // Homepage hero: its own event so GA4 reports it with no custom
        // dimensions - link_url / link_text are GA4's built-in parameters.
        if (section === 'hero') {
            const part = el.closest('.hero-carousel-slide') ? 'carousel'
                : el.closest('.hero-service-link')         ? 'collection_link'
                : el.closest('.hero-shop-btn')             ? 'shop_button'
                : el.closest('.hero-rating-badge')         ? 'rating'
                : el.closest('.hero-delivery')             ? 'delivery'
                : 'other';
            gtag('event', 'hero_click', { link_url: href, link_text: `${part}: ${label}` });
        }

        // Homepage best sellers and category tiles.
        const home = el.closest('.home-bestsellers, .home-categories');
        if (home) gtag('event', 'home_click', { link_url: href, link_text: `${home.id}: ${label}` });
    });
});