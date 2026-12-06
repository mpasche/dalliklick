/**
 * Draws an effect on a canvas using cached image pixels.
 * @callback CanvasEffect
 * @param {HTMLCanvasElement} canvas - Destination for the effect.
 * @param {ImageData | null} pixels - Original cached pixels; null is rejected.
 * @param {number} strength - Effect strength from 0 to 1.
 * @returns {void}
 * @throws {Error} If pixels are missing or a 2D canvas context cannot be created.
 */
const Effects = (() => {
    'use strict';

    const SWIRL_TURNS = 2;
    const MAX_DISTORT_SCALE = 1000;
    const MAX_IMAGE_DIMENSION = 1000;
    const MAX_PIXEL_SIZE = 64;

    /**
     * @param {HTMLImageElement} image - Decoded image with valid natural dimensions.
     * @returns {ImageData} Pixels scaled down to MAX_IMAGE_DIMENSION on the longest side,
     * preserving aspect ratio and never upscaling.
     * @throws {Error} If a 2D canvas context cannot be created or drawing or pixel access fails.
     */
    function readPixels(image) {
        const scale = Math.min(1, MAX_IMAGE_DIMENSION /
            Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) {
            throw new Error('Could not create a 2D canvas context.');
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return context.getImageData(0, 0, canvas.width, canvas.height);
    }

    /**
     * Resizes a canvas to the image and returns its 2D context.
     * @param {HTMLCanvasElement} canvas - Destination for the effect.
     * @param {ImageData} pixels - Original cached pixels.
     * @returns {CanvasRenderingContext2D} Canvas context.
     * @throws {Error} If a 2D canvas context cannot be created.
     */
    function prepareCanvas(canvas, pixels) {
        if (canvas.width !== pixels.width) {
            canvas.width = pixels.width;
        }
        if (canvas.height !== pixels.height) {
            canvas.height = pixels.height;
        }
        const context = canvas.getContext('2d');
        if (!context) {
            throw new Error('Could not create a 2D canvas context.');
        }
        return context;
    }

    /**
     * Transforms the image into a smaller grid of colored pixels.
     * @param {ImageData} source - Original pixels, which remain unchanged.
     * @param {number} strength - 1 for large pixels, 0 for the original image.
     * @returns {{pixels: ImageData, size: number}} Reduced pixels and their square size.
     */
    function pixelate(source, strength) {
        const {width, height, data} = source;
        const level = Math.max(0, Math.min(1, strength));
        const longestSide = Math.max(width, height);
        const minBlocks = Math.ceil(longestSide / MAX_PIXEL_SIZE);
        // Reduce the square size evenly from the largest squares to individual pixels.
        const pixelSize = 1 + (longestSide / minBlocks - 1) * level;
        const columns = Math.ceil(width / pixelSize);
        const rows = Math.ceil(height / pixelSize);
        const result = new ImageData(columns, rows);

        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < columns; x++) {
                // Pick the center color of each block, including partially visible edge blocks.
                const sourceX = Math.min(width - 1,
                    Math.floor((x * pixelSize + Math.min((x + 1) * pixelSize, width)) / 2));
                const sourceY = Math.min(height - 1,
                    Math.floor((y * pixelSize + Math.min((y + 1) * pixelSize, height)) / 2));
                // Copy all four channels (red, green, blue and alpha) from the source pixel.
                const sourceIndex = (sourceY * width + sourceX) * 4;
                const targetIndex = (y * columns + x) * 4;
                result.data[targetIndex] = data[sourceIndex];
                result.data[targetIndex + 1] = data[sourceIndex + 1];
                result.data[targetIndex + 2] = data[sourceIndex + 2];
                result.data[targetIndex + 3] = data[sourceIndex + 3];
            }
        }
        return {pixels: result, size: pixelSize};
    }

    /**
     * Resizes the target canvas to the cached pixels and draws the requested pixelation.
     * @type {CanvasEffect}
     */
    const drawPixelate = (canvas, pixels, strength) => {
        if (pixels === null) {
            throw new Error('No image pixels available for the effect.');
        }
        // Put the reduced pixels on a temporary canvas so they can be scaled up.
        const reduced = pixelate(pixels, strength);
        const reducedCanvas = document.createElement('canvas');
        const reducedContext = prepareCanvas(reducedCanvas, reduced.pixels);
        reducedContext.putImageData(reduced.pixels, 0, 0);

        // Enlarge without smoothing to keep the blocks sharp.
        const context = prepareCanvas(canvas, pixels);
        context.imageSmoothingEnabled = false;
        // Clear previous pixels so transparent areas do not show the old effect.
        context.clearRect(0, 0, canvas.width, canvas.height);
        // Use the same scale on both axes to keep blocks square; the canvas clips the edges.
        context.drawImage(reducedCanvas, 0, 0,
            reduced.pixels.width * reduced.size, reduced.pixels.height * reduced.size);
    };

    /**
     * Transforms the image by twisting it around its center.
     * @param {ImageData} source - Original pixels, which remain unchanged.
     * @param {number} strength - 1 for full swirl, 0 for the original image.
     * @returns {ImageData} New pixels with the source dimensions.
     */
    function swirl(source, strength) {
        const {width, height, data} = source;
        // The distance from the center to a corner defines where the twist reaches zero.
        const centerX = width / 2;
        const centerY = height / 2;
        const radius = Math.hypot(centerX, centerY);
        const maxAngle = strength * SWIRL_TURNS * 2 * Math.PI;
        const result = new ImageData(width, height);

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const dx = x - centerX;
                const dy = y - centerY;
                // Rotate most strongly near the center, gradually reducing the angle towards the corners.
                const angle = maxAngle * (1 - Math.hypot(dx, dy) / radius);
                const cos = Math.cos(angle);
                const sin = Math.sin(angle);
                // Map this output position back to a source pixel, keeping coordinates within the image.
                const sourceX = Math.min(width - 1,
                    Math.max(0, Math.round(centerX + dx * cos - dy * sin)));
                const sourceY = Math.min(height - 1,
                    Math.max(0, Math.round(centerY + dx * sin + dy * cos)));
                // Copy all four channels (red, green, blue and alpha) from the source pixel.
                const sourceIndex = (sourceY * width + sourceX) * 4;
                const targetIndex = (y * width + x) * 4;
                result.data[targetIndex] = data[sourceIndex];
                result.data[targetIndex + 1] = data[sourceIndex + 1];
                result.data[targetIndex + 2] = data[sourceIndex + 2];
                result.data[targetIndex + 3] = data[sourceIndex + 3];
            }
        }
        return result;
    }

    /**
     * Resizes the target canvas to the cached pixels and draws the requested swirl.
     * @type {CanvasEffect}
     */
    const drawSwirl = (canvas, pixels, strength) => {
        if (pixels === null) {
            throw new Error('No image pixels available for the effect.');
        }
        const context = prepareCanvas(canvas, pixels);
        context.putImageData(swirl(pixels, strength), 0, 0);
    };

    return Object.freeze({
        MAX_DISTORT_SCALE,
        readPixels,
        drawPixelate,
        drawSwirl
    });
})();
