import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { Octokit } from "@octokit/rest";

let connectionSettings: any;

async function getAccessToken() {
  if (
    connectionSettings &&
    connectionSettings.settings.expires_at &&
    new Date(connectionSettings.settings.expires_at).getTime() > Date.now()
  ) {
    return connectionSettings.settings.access_token;
  }

  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;

  if (!xReplitToken) {
    throw new Error("X_REPLIT_TOKEN not found for repl/depl");
  }

  connectionSettings = await fetch(
    "https://" +
      hostname +
      "/api/v2/connection?include_secrets=true&connector_names=github",
    {
      headers: {
        Accept: "application/json",
        X_REPLIT_TOKEN: xReplitToken,
      },
    },
  )
    .then((res) => res.json())
    .then((data) => data.items?.[0]);

  const accessToken =
    connectionSettings?.settings?.access_token ||
    connectionSettings?.settings?.oauth?.credentials?.access_token;

  if (!connectionSettings || !accessToken) {
    throw new Error("GitHub not connected");
  }
  return accessToken;
}

async function getUncachableGitHubClient() {
  const accessToken = await getAccessToken();
  return new Octokit({ auth: accessToken });
}

/**
 * GitHub Repository Search Tool
 * Searches for code and files in the clerk/clerk-docs repository
 */
export const searchClerkRepoTool = createTool({
  id: "search-clerk-repo",
  description:
    "Searches for code, files, or content in the Clerk documentation repository (clerk/clerk-docs). Use this to find relevant documentation, code examples, or specific topics.",
  inputSchema: z.object({
    query: z
      .string()
      .describe(
        "Search query to find in the repository (e.g., 'authentication setup', 'useAuth hook', 'Next.js integration')",
      ),
    maxResults: z
      .number()
      .optional()
      .default(5)
      .describe("Maximum number of search results to return (default: 5)"),
  }),
  outputSchema: z.object({
    results: z.array(
      z.object({
        path: z.string(),
        fileName: z.string(),
        snippet: z.string(),
        url: z.string(),
      }),
    ),
    totalCount: z.number(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🔍 [searchClerkRepoTool] Starting search", {
      query: context.query,
      maxResults: context.maxResults,
    });

    try {
      const octokit = await getUncachableGitHubClient();

      logger?.info("🔍 [searchClerkRepoTool] Searching repository...");

      // Search for code in the repository
      const searchResponse = await octokit.rest.search.code({
        q: `${context.query} repo:clerk/clerk-docs`,
        per_page: context.maxResults,
      });

      logger?.info("🔍 [searchClerkRepoTool] Search completed", {
        totalCount: searchResponse.data.total_count,
        itemsReturned: searchResponse.data.items.length,
      });

      const results = searchResponse.data.items.map((item) => ({
        path: item.path,
        fileName: item.name,
        snippet: item.text_matches?.[0]?.fragment || "No snippet available",
        url: item.html_url,
      }));

      logger?.info("✅ [searchClerkRepoTool] Successfully retrieved results");

      return {
        results,
        totalCount: searchResponse.data.total_count,
      };
    } catch (error) {
      logger?.error("❌ [searchClerkRepoTool] Error searching repository", {
        error: String(error),
      });
      throw error;
    }
  },
});

/**
 * GitHub File Reader Tool
 * Reads the content of a specific file from the clerk/clerk-docs repository
 */
export const readClerkRepoFileTool = createTool({
  id: "read-clerk-repo-file",
  description:
    "Reads the full content of a specific file from the Clerk documentation repository. Use this when you need to see the complete contents of a documentation file or code example.",
  inputSchema: z.object({
    filePath: z
      .string()
      .describe(
        "Path to the file in the repository (e.g., 'docs/quickstarts/nextjs.mdx', 'README.md')",
      ),
  }),
  outputSchema: z.object({
    content: z.string(),
    path: z.string(),
    size: z.number(),
    url: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📖 [readClerkRepoFileTool] Reading file", {
      filePath: context.filePath,
    });

    try {
      const octokit = await getUncachableGitHubClient();

      logger?.info("📖 [readClerkRepoFileTool] Fetching file from GitHub...");

      const fileResponse = await octokit.rest.repos.getContent({
        owner: "clerk",
        repo: "clerk-docs",
        path: context.filePath,
      });

      if (!("content" in fileResponse.data)) {
        throw new Error("File content not available (might be a directory)");
      }

      // Decode base64 content
      const content = Buffer.from(
        fileResponse.data.content,
        "base64",
      ).toString("utf-8");

      logger?.info("✅ [readClerkRepoFileTool] Successfully read file", {
        size: fileResponse.data.size,
        path: fileResponse.data.path,
      });

      return {
        content,
        path: fileResponse.data.path,
        size: fileResponse.data.size,
        url: fileResponse.data.html_url || "",
      };
    } catch (error) {
      logger?.error("❌ [readClerkRepoFileTool] Error reading file", {
        error: String(error),
      });
      throw error;
    }
  },
});

/**
 * GitHub Repository Structure Tool
 * Lists files and directories in a specific path of the clerk/clerk-docs repository
 */
export const listClerkRepoContentsTool = createTool({
  id: "list-clerk-repo-contents",
  description:
    "Lists files and directories in a specific path of the Clerk documentation repository. Use this to explore the repository structure and find relevant files.",
  inputSchema: z.object({
    path: z
      .string()
      .optional()
      .default("")
      .describe(
        "Directory path in the repository (leave empty for root, e.g., 'docs' or 'docs/quickstarts')",
      ),
  }),
  outputSchema: z.object({
    items: z.array(
      z.object({
        name: z.string(),
        path: z.string(),
        type: z.enum(["file", "dir"]),
        size: z.number().optional(),
        url: z.string(),
      }),
    ),
    path: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📂 [listClerkRepoContentsTool] Listing directory", {
      path: context.path || "root",
    });

    try {
      const octokit = await getUncachableGitHubClient();

      logger?.info(
        "📂 [listClerkRepoContentsTool] Fetching directory contents...",
      );

      const contentsResponse = await octokit.rest.repos.getContent({
        owner: "clerk",
        repo: "clerk-docs",
        path: context.path || "",
      });

      if (!Array.isArray(contentsResponse.data)) {
        throw new Error("Path points to a file, not a directory");
      }

      const items = contentsResponse.data.map((item) => ({
        name: item.name,
        path: item.path,
        type: item.type as "file" | "dir",
        size: item.size,
        url: item.html_url || "",
      }));

      logger?.info("✅ [listClerkRepoContentsTool] Successfully listed items", {
        count: items.length,
      });

      return {
        items,
        path: context.path || "root",
      };
    } catch (error) {
      logger?.error(
        "❌ [listClerkRepoContentsTool] Error listing directory",
        {
          error: String(error),
        },
      );
      throw error;
    }
  },
});
