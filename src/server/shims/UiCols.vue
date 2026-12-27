<!--
  The server's pages, in place of components/ui/UiCols.vue: the two groups are two columns where there's room for them
  (the rules are in ../shell.css), else one under the other. Which section is in which column is fixed by the page, so
  a section that opens or grows never moves another one across; reading and Tab order go down the left column first.
  A page with sections in one group only keeps one column of a readable width.
-->
<template>
  <div class="cols">
    <div class="cols-a"><slot /></div>
    <div class="cols-b"><slot name="more" /></div>
  </div>
</template>
