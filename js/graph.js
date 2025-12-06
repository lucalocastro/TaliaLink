/**
 * TaliaLink - Advanced SEO Link Analysis Chrome Extension
 * Network Graph Visualization Module
 * 
 * @copyright Copyright (c) 2024 TaliaLink
 * @license MIT
 * @version 1.6.0
 */

export class NetworkGraph {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        this.nodes = [];
        this.links = [];
        this.width = this.canvas.offsetWidth;
        this.height = this.canvas.offsetHeight;
        this.isRunning = false;
        this.animationId = null;

        // Resize observer
        this.resizeObserver = new ResizeObserver(() => {
            if (this.canvas.parentElement) {
                this.resize();
            }
        });
        this.resizeObserver.observe(this.canvas.parentElement);

        // Simulation Params
        this.repulsion = 500;
        this.springLength = 80;
        this.springForce = 0.05;
        this.damping = 0.9;

        // State
        this.isDragging = false;
        this.dragNode = null;
        this.hoverNode = null;
        this.offsetX = 0;
        this.offsetY = 0;
        this.zoom = 1;

        // Inputs
        this.setupEvents();
        this.resize();
    }

    setData(crawlResults) {
        // Transform crawl results to graph data
        const nodeMap = new Map();
        this.links = [];
        this.nodes = [];

        // 1. Create Nodes
        crawlResults.forEach(page => {
            if (!nodeMap.has(page.url)) {
                nodeMap.set(page.url, {
                    id: page.url,
                    status: page.status,
                    broken: page.brokenLinks > 0 || page.status >= 400 || page.status === 'Error',
                    label: this.shortUrl(page.url),
                    x: Math.random() * this.width,
                    y: Math.random() * this.height,
                    vx: 0,
                    vy: 0,
                    radius: 5 + Math.log(page.links || 1) * 2
                });
            }
        });

        this.nodes = Array.from(nodeMap.values());

        // Start Loop
        this.isRunning = true;
        this.animate();
    }

    setDataFromCrawler(results) {
        // Stop previous animation if any
        if (this.isRunning) this.destroy();

        // Helper for matching
        const norm = (u) => {
            try { return new URL(u).pathname.replace(/\/$/, ''); }
            catch (e) { return u; }
        };

        this.nodes = results.map(r => ({
            id: r.url,
            normId: norm(r.url), // Store normalized ID for matching
            status: r.status,
            broken: r.brokenLinks > 0 || r.status >= 400 || r.status === 'Error',
            label: this.shortUrl(r.url),
            x: this.width / 2 + (Math.random() - 0.5) * 100,
            y: this.height / 2 + (Math.random() - 0.5) * 100,
            vx: 0, vy: 0,
            radius: r.status === 'Error' || r.status >= 400 ? 8 : 5
        }));

        // Build Map for fast lookup
        const nodeMap = new Map();
        this.nodes.forEach(n => {
            nodeMap.set(n.id, n);
            nodeMap.set(n.normId, n); // soft match
        });

        this.links = [];
        results.forEach(r => {
            if (r.internalLinks) {
                r.internalLinks.forEach(targetUrl => {
                    // Try exact match then soft match
                    let target = nodeMap.get(targetUrl) || nodeMap.get(norm(targetUrl));
                    let source = nodeMap.get(r.url);

                    if (source && target && source !== target) {
                        // Avoid duplicate edges
                        const edgeId = [source.id, target.id].sort().join('-');
                        if (!this.links.find(l => l.id === edgeId)) {
                            this.links.push({
                                id: edgeId,
                                source: source,
                                target: target
                            });
                        }
                    }
                });
            }
        });

        this.isRunning = true;
        this.animate();
    }

    shortUrl(url) {
        try {
            return new URL(url).pathname;
        } catch (e) { return url.substring(0, 20); }
    }

    resize() {
        if (!this.canvas || !this.canvas.parentElement) return;
        this.width = this.canvas.parentElement.offsetWidth || 800;
        this.height = this.canvas.parentElement.offsetHeight || 600;
        this.canvas.width = this.width;
        this.canvas.height = this.height;
    }

    update() {
        // Physics Loop (Force Directed)
        for (let i = 0; i < this.nodes.length; i++) {
            let n = this.nodes[i];

            // Repulsion
            for (let j = i + 1; j < this.nodes.length; j++) {
                let m = this.nodes[j];
                let dx = n.x - m.x;
                let dy = n.y - m.y;
                let dist = Math.sqrt(dx * dx + dy * dy) || 1;
                let force = this.repulsion / (dist * dist);

                let fx = (dx / dist) * force;
                let fy = (dy / dist) * force;

                n.vx += fx; n.vy += fy;
                m.vx -= fx; m.vy -= fy;
            }

            // Center Gravity
            let dx = this.width / 2 - n.x;
            let dy = this.height / 2 - n.y;
            n.vx += dx * 0.005;
            n.vy += dy * 0.005;

            // Apply Velocity
            n.vx *= this.damping;
            n.vy *= this.damping;
            n.x += n.vx;
            n.y += n.vy;
        }
    }

    draw() {
        this.ctx.clearRect(0, 0, this.width, this.height);
        this.ctx.save();
        this.ctx.translate(this.offsetX, this.offsetY);
        this.ctx.scale(this.zoom, this.zoom);

        // Draw Links
        this.links.forEach(l => {
            let isConnected = false;
            if (this.hoverNode) {
                isConnected = (l.source === this.hoverNode || l.target === this.hoverNode);
            }

            this.ctx.beginPath();
            this.ctx.moveTo(l.source.x, l.source.y);
            this.ctx.lineTo(l.target.x, l.target.y);

            if (this.hoverNode) {
                if (isConnected) {
                    this.ctx.strokeStyle = '#ffffff';
                    this.ctx.lineWidth = 1.5;
                    this.ctx.globalAlpha = 1.0;
                } else {
                    this.ctx.strokeStyle = '#334155';
                    this.ctx.lineWidth = 1;
                    this.ctx.globalAlpha = 0.1; // Fade out non-connected
                }
            } else {
                this.ctx.strokeStyle = '#334155';
                this.ctx.lineWidth = 1;
                this.ctx.globalAlpha = 1.0;
            }
            this.ctx.stroke();
        });
        this.ctx.globalAlpha = 1.0; // Reset

        // Draw Nodes
        this.nodes.forEach(n => {
            this.ctx.beginPath();
            this.ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
            // Color Logic
            if (n.broken || n.status === 'Error' || n.status >= 400) this.ctx.fillStyle = '#ef4444'; // Red
            else if (n.status >= 300 && n.status < 400) this.ctx.fillStyle = '#f59e0b'; // Orange
            else this.ctx.fillStyle = '#10b981'; // Green

            // Highlight hovered node
            if (n === this.hoverNode) {
                this.ctx.strokeStyle = '#ffffff';
                this.ctx.lineWidth = 2;
            } else {
                this.ctx.strokeStyle = '#fff';
                this.ctx.lineWidth = 1;
            }

            this.ctx.fill();
            this.ctx.stroke();

            // Label
            if (this.zoom > 0.8 || n.broken || n === this.hoverNode) {
                this.ctx.fillStyle = '#cbd5e1';
                this.ctx.font = '10px Inter';
                // Always active for hover
                if (n === this.hoverNode) {
                    this.ctx.fillStyle = '#ffffff';
                    this.ctx.font = 'bold 11px Inter';
                }
                this.ctx.fillText(n.label, n.x + 8, n.y + 3);
            }
        });

        this.ctx.restore();
    }

    animate() {
        if (!this.isRunning) return;
        this.update();
        this.draw();
        this.animationId = requestAnimationFrame(() => this.animate());
    }

    destroy() {
        this.isRunning = false;
        if (this.animationId) cancelAnimationFrame(this.animationId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        this.nodes = [];
        this.links = [];
        this.ctx.clearRect(0, 0, this.width, this.height);
    }

    setupEvents() {
        // Zoom
        this.canvas.addEventListener('wheel', e => {
            e.preventDefault();
            const delta = e.deltaY > 0 ? 0.9 : 1.1;
            this.zoom *= delta;
        });

        // Drag/Pan
        this.canvas.addEventListener('mousedown', e => {
            const rect = this.canvas.getBoundingClientRect();
            // Store raw client coordinates for click detection
            this.dragStartPos = { x: e.clientX, y: e.clientY };

            const mx = (e.clientX - rect.left - this.offsetX) / this.zoom;
            const my = (e.clientY - rect.top - this.offsetY) / this.zoom;

            // Check node hit
            const hit = this.nodes.find(n => {
                const dist = Math.sqrt((n.x - mx) ** 2 + (n.y - my) ** 2);
                return dist < n.radius + 5;
            });

            if (hit) {
                this.dragNode = hit;
                this.isDragging = true;
            } else {
                this.isPanning = true;
                this.panStart = { x: e.clientX, y: e.clientY };
            }
        });

        this.canvas.addEventListener('mousemove', e => {
            const rect = this.canvas.getBoundingClientRect();
            const mx = (e.clientX - rect.left - this.offsetX) / this.zoom;
            const my = (e.clientY - rect.top - this.offsetY) / this.zoom;

            if (this.dragNode) {
                this.dragNode.x = mx;
                this.dragNode.y = my;
                this.dragNode.vx = 0; this.dragNode.vy = 0;
            } else if (this.isPanning) {
                this.offsetX += e.clientX - this.panStart.x;
                this.offsetY += e.clientY - this.panStart.y;
                this.panStart = { x: e.clientX, y: e.clientY };
            } else {
                // Hover Detection
                const hovered = this.nodes.find(n => {
                    const dist = Math.sqrt((n.x - mx) ** 2 + (n.y - my) ** 2);
                    return dist < n.radius + 5;
                });

                // Only trigger update if hover state changes
                if (this.hoverNode !== hovered) {
                    this.hoverNode = hovered || null;
                    if (this.canvas.style) this.canvas.style.cursor = hovered ? 'pointer' : 'default';
                }
            }
        });

        this.canvas.addEventListener('mouseup', (e) => {
            // Check for click (minimal movement)
            if (this.dragStartPos) {
                const dx = e.clientX - this.dragStartPos.x;
                const dy = e.clientY - this.dragStartPos.y;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < 5 && this.dragNode) {
                    // It's a click!
                    if (this.dragNode.id) window.open(this.dragNode.id, '_blank');
                }
            }

            this.dragNode = null;
            this.isDragging = false;
            this.isPanning = false;
            this.dragStartPos = null;
        });
    }
}
