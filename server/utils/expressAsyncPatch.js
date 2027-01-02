/**
 * Express 4 does not catch Promise rejections from async route handlers.
 */
const express = require('express');

const METHODS = ['get', 'post', 'put', 'delete', 'patch', 'options', 'head', 'all'];

function isExpressRouter(fn) {
  return typeof fn === 'function' && typeof fn.handle === 'function' && Array.isArray(fn.stack);
}

function wrapRouteHandler(fn) {
  if (typeof fn !== 'function') return fn;
  if (isExpressRouter(fn)) return fn;
  if (fn.length === 4) return fn;

  return function expressAsyncWrappedHandler(req, res, next) {
    try {
      const result = fn(req, res, next);
      if (result != null && typeof result.then === 'function') {
        result.catch(next);
      }
    } catch (err) {
      next(err);
    }
  };
}

function wrapRouteArgs(args) {
  return args.map((arg) => wrapRouteHandler(arg));
}

function patchRouterLike(routerLike) {
  if (!routerLike || routerLike.__spotiqueueAsyncPatched) return;
  routerLike.__spotiqueueAsyncPatched = true;

  for (const method of METHODS) {
    const original = routerLike[method];
    if (typeof original !== 'function') continue;
    routerLike[method] = function patchedRouteMethod(...args) {
      return original.apply(this, wrapRouteArgs(args));
    };
  }

  const originalUse = routerLike.use;
  routerLike.use = function patchedUse(...args) {
    return originalUse.apply(this, wrapRouteArgs(args));
  };
}

function installExpressAsyncPatch() {
  patchRouterLike(express.Router.prototype);
  patchRouterLike(express.application);
}

installExpressAsyncPatch();

module.exports = {
  wrapRouteHandler,
  installExpressAsyncPatch
};