import type { Parser } from "prettier";
import type { JsonataError } from "jsonata";
import type { JsonataASTNode } from "../types";
import jsonata from "jsonata";

export interface JsonataComment {
  type: "BlockComment" | "LineComment";
  value: string;
  start: number;
  end: number;
}

export const parse: Parser<JsonataASTNode & { jsonataComments: JsonataComment[] }>["parse"] = (expression) => {
  try {
    const jsonataComments: JsonataComment[] = [];
    
    // Extract block comments /* */
    const blockCommentMatches = expression.matchAll(/\/\*((\*(?!\/)|[^*])*)\*\//g);
    for (const commentMatch of blockCommentMatches) {
      const start = commentMatch.index;
      if (start === undefined) continue;

      const fullMatch = commentMatch[0];
      const value = commentMatch[1] || "";
      
      jsonataComments.push({
        type: "BlockComment",
        value: value.trim(),
        start,
        end: start + fullMatch.length,
      });
    }
    
    // Extract line comments //
    const lineCommentMatches = expression.matchAll(/\/\/.*$/gm);
    for (const commentMatch of lineCommentMatches) {
      const start = commentMatch.index;
      if (start === undefined) continue;

      const fullMatch = commentMatch[0];
      const value = fullMatch.slice(2); // Remove //
      
      jsonataComments.push({
        type: "LineComment",
        value: value.trim(),
        start,
        end: start + fullMatch.length,
      });
    }
    
    // Sort comments by position
    jsonataComments.sort((a, b) => a.start - b.start);

    const ast = jsonata(expression).ast() as JsonataASTNode;
    
    // Attach comments to AST nodes based on position
    attachCommentsToAST(ast, jsonataComments);
    
    return { ...ast, jsonataComments };
  } catch (e) {
    const error = e as JsonataError;
    const debugInfoKeys: Array<keyof JsonataError> = ["code", "position", "token"];
    const debugInfoParts = debugInfoKeys
      .filter((key) => error[key] !== undefined)
      .map((key) => `${key}: ${error[key]}`);

    const errorMessage = [error.message, ...debugInfoParts].join(", ");
    throw new Error(errorMessage);
  }
};

export const locStart: Parser<JsonataASTNode>["locStart"] = (node): number => node.position;

// JSONata AST is not storing info about the end position of a statement represented by a given node,
// therefore we can't populate the `locEnd` callback correctly.
export const locEnd: Parser<JsonataASTNode>["locEnd"] = (): number => 0;

// Function to attach comments to AST nodes based on their position
function attachCommentsToAST(node: JsonataASTNode, comments: JsonataComment[]): void {
  if (!node.position) return;
  
  // Find comments that should be attached to this node
  const nodeComments = comments.filter(comment => {
    // Attach comments that are positioned before or within this node
    return comment.start >= node.position && comment.start < (node.position + 100); // Rough heuristic
  });
  
  // Add comments to the node (we'll need to extend the AST type)
  if (nodeComments.length > 0) {
    (node as any).comments = nodeComments;
  }
  
  // Recursively attach comments to child nodes
  if (node.type === "path" && node.steps) {
    node.steps.forEach(step => attachCommentsToAST(step, comments));
  }
  
  if (node.type === "function" && node.arguments) {
    node.arguments.forEach(arg => attachCommentsToAST(arg, comments));
  }
  
  if (node.type === "block" && node.expressions) {
    node.expressions.forEach(expr => attachCommentsToAST(expr, comments));
  }
  
  if (node.type === "condition") {
    if (node.condition) attachCommentsToAST(node.condition, comments);
    if (node.then) attachCommentsToAST(node.then, comments);
    if (node.else) attachCommentsToAST(node.else, comments);
  }
  
  if (node.type === "binary") {
    if (node.lhs) attachCommentsToAST(node.lhs, comments);
    if (node.rhs) attachCommentsToAST(node.rhs, comments);
  }
  
  if (node.type === "unary" && node.lhs) {
    node.lhs.forEach(item => {
      if (Array.isArray(item)) {
        item.forEach(subItem => attachCommentsToAST(subItem, comments));
      } else {
        attachCommentsToAST(item, comments);
      }
    });
  }
}
