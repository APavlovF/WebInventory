import { defineConfig } from 'vite';
import plugin from '@vitejs/plugin-react';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [plugin()],
    resolve: {
        dedupe: ['react', 'react-dom'],
		alias: {
            react: path.resolve(import.meta.dirname, 'node_modules/react'),
            'react-dom': path.resolve(import.meta.dirname, 'node_modules/react-dom'),
        },
    },
	server: {
        port: 56932,
    }
})
