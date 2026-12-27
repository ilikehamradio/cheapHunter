<!--
  The sections of a screen in two groups: the first (default slot), then the rest (`more`). In the phone app this adds
  nothing: the sections follow each other in one column, on a tablet too. The server's pages swap it for
  server/shims/UiCols.vue, which puts the two groups side by side on a wide screen.
-->
<template>
  <slot />
  <slot name="more" />
</template>
