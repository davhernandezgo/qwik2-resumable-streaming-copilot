import { qwikVite } from "@qwik.dev/core/optimizer";
import { qwikRouter } from "@qwik.dev/router/vite";
import { defineConfig, type UserConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import pkg from "./package.json";

type PkgDep = Record<string, string>;
const { dependencies = {}, devDependencies = {} } = pkg as unknown as {
  dependencies: PkgDep;
  devDependencies: PkgDep;
};

const duplicateDeps = Object.keys(devDependencies).filter(
  (dep) => dependencies[dep],
);
if (duplicateDeps.length > 0) {
  throw new Error(
    `Duplicate dependencies in dependencies and devDependencies: ${duplicateDeps.join(", ")}`,
  );
}

export default defineConfig((): UserConfig => {
  return {
    plugins: [qwikRouter(), qwikVite(), tsconfigPaths({ root: "." })],
    optimizeDeps: {
      exclude: ["ws"],
    },
    server: {
      headers: {
        "Cache-Control": "public, max-age=0",
      },
    },
    preview: {
      headers: {
        "Cache-Control": "public, max-age=600",
      },
    },
  };
});
