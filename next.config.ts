import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    images: {
        // Uploaded images live in Supabase Storage. Only this host is allowed:
        // whitelisting arbitrary remote hosts would turn the image optimizer
        // into an open proxy. Pasted external links are rendered unoptimized
        // instead, so they do not need an entry here.
        remotePatterns: [
            { protocol: "https", hostname: "*.supabase.co", pathname: "/storage/v1/object/public/**" },
        ],
    },
    poweredByHeader: false,
    async headers() {
        const securityHeaders = [
            { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "X-Frame-Options", value: "SAMEORIGIN" },
            { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
            { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
            { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ];
        return [
            { source: "/:path*", headers: securityHeaders },
            // Back office and quote links are private: keep them out of search results.
            { source: "/admin/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
            { source: "/api/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
        ];
    },
    async redirects() {
        return [
            { source: "/index.php", destination: "/", permanent: true },
            { source: "/about-us.php", destination: "/about", permanent: true },
            { source: "/about.php", destination: "/about", permanent: true },
            { source: "/service.php", destination: "/services", permanent: true },
            { source: "/services.php", destination: "/services", permanent: true },
            { source: "/product.php", destination: "/products", permanent: true },
            { source: "/products.php", destination: "/products", permanent: true },
            { source: "/contact.php", destination: "/contact", permanent: true },
        ];
    },
};

export default nextConfig;
