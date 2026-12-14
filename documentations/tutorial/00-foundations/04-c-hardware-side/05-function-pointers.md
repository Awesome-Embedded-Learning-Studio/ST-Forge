---
title: 函数指针：把语法拿下，中断那一章见
description: 函数也是内存里有地址的东西，能存函数地址的变量就是函数指针。咱们把声明念熟，看硬件怎么靠一张函数指针的表进中断，再合上文档给全章做个自检。
chapter: 0
order: 5
tags:
  - blue-pill
  - c-language
difficulty: beginner
---

# 函数指针：把语法拿下，中断那一章见

[上一页](./04-volatile)结尾咱们留了个话头：volatile 当不了锁，拦不住中断把咱们的读改写劈成两半，这个麻烦咱们得等异常与中断那一章再正面收拾。而在收拾它之前，咱们手里还差最后一件工具，就是这一页的主角：函数指针。它是出了名的语法劝退大户，写法里的星号、括号、const 挤成一团，把不少人吓住了。

咱们把它当普通东西看。函数编译出来的就是一段指令，而指令也是放在内存里、有地址的东西，能存函数地址的变量就是函数指针。咱们写个最小的程序，用一张表存了两个函数，然后咱们按下标调用：

```c
#include <stdio.h>

static void led_on(void)
{
    puts("PC13 pull low, LED on");
}

static void led_off(void)
{
    puts("PC13 pull high, LED off");
}

int main(void)
{
    void (*const handlers[2])(void) = { led_on, led_off };

    handlers[0]();
    handlers[1]();

    printf("handlers[0] = %p, led_on  = %p\n",
           (void *)handlers[0], (void *)&led_on);
    printf("handlers[1] = %p, led_off = %p\n",
           (void *)handlers[1], (void *)&led_off);
    return 0;
}
```

```console
$ gcc -Wall -Wextra -O2 fnptr.c -o fnptr
$ ./fnptr
PC13 pull low, LED on
PC13 pull high, LED off
handlers[0] = 0x57e276c171c0, led_on  = 0x57e276c171c0
handlers[1] = 0x57e276c171b0, led_off = 0x57e276c171b0
```

咱们对着输出走读。头两行是 `handlers[0]();` 和 `handlers[1]();` 的效果，跟咱们直接写 `led_on();` 没有差别。后两行咱们把表项和函数本体的地址都打出来，两个数是一模一样的，表里存的就是函数的入口地址。本机开了地址随机化，每次跑地址都不同，但表项跟函数本体打出来的永远是同一个数，咱们要认的就是对得上这件事，具体的数值不用记。

## 把声明一行一行念下来

声明那行值得咱们单独拎出来念：`void (*const handlers[2])(void)`。咱们画一张图，把它从里到外认了一遍：

```mermaid
flowchart TD
    A["void (*const handlers[2])(void)"]
    A --> B["handlers[2]<br/>两个元素的数组"]
    A --> C["*<br/>每个元素装的是指针"]
    A --> D["const<br/>表建好之后就不再动"]
    A --> E["(void)<br/>指向无参数的函数"]
    A --> F["开头的 void<br/>函数没有返回值"]
```

念出来的意思就是：handlers 这个名字底下是一个装了两个元素的数组，每个元素存的是指针，指向无参数、无返回的函数，const 是在说表建好了之后就不再改。C 的声明语法到这就到顶了，再没有更绕的写法。这一行咱们念熟，往后读向量表、读回调注册就都不怵了。

const 的分量也值得咱们称一称。表建好了之后就不再改，const 就是替咱们守这个约定的：谁想在半路把表项换成别的函数，编译器当场就把错报了出来，出错的事咱们在编译时就了结了。输出的后两行里还藏着一个细节，您值得多看一眼。咱们打印表项时写的是 `handlers[0]`，打印函数本体时咱们写的是 `&led_on`，两种写法打出来的是同一个数，因为 C 里函数名一到取值的场合就退化成入口地址，加不加 `&` 咱们拿到的都是同一个地址。表编译完以后住在板子的哪一段内存，链接脚本说了算，黄金模板那一章咱们读链接脚本的时候会看到它的去处。

## 中断来了，硬件做的就是查表跳转

它为什么是嵌入式的必修？因为中断来的时候，硬件干的事就是查表，按表项里存的地址跳过去。表的名字叫向量表，表项装的就是函数指针。咱们翻到 Armv7-M 架构参考手册，它把话写得很直白：向量表里放的是栈指针的初始化值，外加每一个异常处理函数的入口地址<RefLink id="1" preview="Armv7-M Architecture Reference Manual, B1.5.3 The vector table" />。一个异常的级别高到要压过当前正在跑的指令流时，处理器替您把关键上下文自动压进栈，然后跳到对应异常向量指向的那段代码<RefLink id="2" preview="Armv7-M Architecture Reference Manual, B1.5 Armv7-M exception model" />。

所以咱们这门课后面会写的 EXTI15_10_IRQHandler（外部中断 10 到 15 号线共用的处理函数）、SysTick_Handler（系统滴答定时器的处理函数），咱们从来没在任何一行 C 代码里调用过它们。真的轮到它们跑，是硬件在中断来的时候按表把地址装进 PC。PC（程序计数器）里存的就是 CPU 下一条要取的指令地址，线程模式跟处理模式的切换咱们在[处理器那一章](../../02-processor/01-programming-model/07-thread-and-handler)见过，中断入口正是从线程模式切进处理模式的地方。异常与中断那一章会把向量表的结构整个摊开，启动那一章咱们逐行读启动文件，亲眼看到向量表被摆进 Flash 的最前面。

这里咱们陪您卖个关子：向量表的第 0 项装的还不是函数指针。手册的向量表格式表里写得明白，表的第 0 个字是 SP_main，也就是主栈指针的复位值<RefLink id="1" />。为什么第 0 个字要让给栈指针，到时候异常与中断那一章有整章的内容可以讲。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读 Flash 的读数就行）。
要观察什么：咱们用调试器从地址 0x00000000 起，把向量表的头几个字读出来，再对照启动文件里写的表项。
预期现象：咱们应当看到第 0 个字是栈顶地址，第 1 个字往后是各个处理函数的入口地址，理由是向量表的第 0 个字放 SP_main 的复位值。
手册依据：Armv7-M 架构参考手册的 B1.5.3 节 The vector table，里面写了第 0 个字放的是 SP_main。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 别的场合也常见

中断是它最大的用场，但平时的场合也不少。回调注册您以后到处见，您把一个函数登记给某个模块，事情发生时它替您调用。状态机的跳表也是一类，拿状态编号当数组的下标，一行就把转移做完了。驱动把发送一个字节的办法当成参数递进去，也是常见的用法，换了发送途径就换一个函数递进来，驱动的代码一个字不用改。

## 合上文档，自检一下

这一章咱们没有板子可看，验证的活全在电脑上。这一章的五件工具，咱们挨个都真编真跑过了。定宽类型的宽度，位操作的四个惯用法，结构体指针的地址算术，volatile 的禁令，函数指针的语法，每一样都有真的输出留在咱们的终端里。咱们合上文档，您试着不查资料把下面几个问题答出来：

- 寄存器操作为什么不用 int，uint32_t 拿什么保证了什么？
- 想把一个寄存器的第 5 位清 0、别的位原样不动，一行怎么写？
- GPIOC->BSRR 的地址 0x40011010 是怎么一步步算出来的？
- volatile 是说给谁听的，少了它 -O2 下的轮询会变成什么样子，为什么？
- 中断处理函数为什么从来没人显式调用，是谁在调它？

然后咱们动一次手，二十分钟也就够了。把[上一页](./04-volatile)里的 poll.c 源码原样存下来，用 -O0 和 -O2 的档位各编一次，objdump 的输出各看一眼，找到跳到自己的 b.n 指令，亲眼看一遍死循环长什么样。您再把声明里的 volatile 删掉或者加回去各编一次，看载入的指令怎么搬进搬出循环。哪一问卡住了，就翻回上面相应的页面再看一遍，五个问题正好对应这一章的五页，一页一页地对回去。

::: tip 三层验证
- 🖥 电脑：咱们在开发电脑上做纯逻辑验证，这一章的五样工具全部在这一层练熟，能在电脑上跑的每段都真编真跑，给 ARM 编的例子真编加反汇编。
- 🔬 模拟器：咱们在 micro-forge（跑在开发电脑上的 Cortex-M3 模拟器）里验证，这一章用不上，等咱们看指令一条条在 Cortex-M3 上走的时候再进场。
- 🔌 真板：咱们在 Blue Pill 实际硬件上验证，这一章一次不碰板子，算出来的 0x40011010 要真写进去，向量表要真读出来，真要写、真要读，都等异常与中断那一章上板的时候，照这一章各页留的实验记录逐条兑现。
:::

黄金模板那一章咱们把工程跑起来，结构一个文件一个文件地认过去，烧进 Blue Pill 的芯片里，点亮第一盏会呼吸的灯。这一章备下的五件工具，会在黄金模板里一件一件地派上用场。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2018"
    chapter="B1.5.3 The vector table"
    quotes="The vector table contains the initialization value for the stack pointer, and the entry point addresses of each exception handler. || Word offset in table 0: SP_main. This is the reset value of the Main stack pointer."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2018"
    chapter="B1.5 Armv7-M exception model"
    quotes="When an exception other than reset preempts an instruction stream, the processor automatically saves key context information onto the stack, and execution branches to the code pointed to by the corresponding exception vector."
  />
</ReferenceCard>
