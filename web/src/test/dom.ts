// Preparação dos testes de componentes (ambiente jsdom): matchers do jest-dom e limpeza da tela entre testes.
import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);
